"""B3: reporting a file.

Covers filing a report (validation, one open report per student per file,
the race the partial unique index catches, the rate limit), who may list and
close reports, resolve / dismiss with their audit entries and reporter
notifications, resolve-with-delete through the B0 delete path, and account
export / purge.
"""
import threading
from unittest.mock import patch
from uuid import UUID, uuid4

import pytest
from sqlalchemy.exc import IntegrityError
from sqlmodel import Session, select

import database

from models import AuditLog, Material, MaterialReport, User, UserNotification, UserSettings
from routers.account import build_export
from routers.directory import _purge_user_data
from schemas import REPORT_DETAILS_MAX_LENGTH, REPORT_NOTE_MAX_LENGTH
from utils.notify import render


@pytest.fixture(autouse=True)
def _no_email(monkeypatch):
    # In-app rows only unless a test opts in.
    for k in ("RESEND_API_KEY", "EMAIL_FROM", "EMAIL_TOKEN_SECRET"):
        monkeypatch.delenv(k, raising=False)


def _material(db, seed, title="Midterm 2024", uploader_id=None):
    m = Material(title=title, academic_year=1, material_year=2024, course_id=seed.course_id,
                 lecturer_id=seed.lecturer_id, type_id=seed.type_id,
                 uploader_id=uploader_id or seed.student_a_id, file_url="materials/m.pdf")
    db.add(m); db.commit(); db.refresh(m)
    return m.id


def _report(client, file_id, reason="wrong", details=None):
    payload = {"reason": reason}
    if details is not None:
        payload["details"] = details
    return client.post(f"/api/v1/files/{file_id}/report", json=payload)


def _list(client, status=None):
    url = "/api/v1/admin/reports" + (f"?status={status}" if status else "")
    r = client.get(url)
    assert r.status_code == 200, r.text
    return r.json()


def _resolve(client, report_id, **body):
    return client.post(f"/api/v1/admin/reports/{report_id}/resolve", json=body)


def _dismiss(client, report_id, **body):
    return client.post(f"/api/v1/admin/reports/{report_id}/dismiss", json=body)


def _notifs(db, user_id):
    db.expire_all()
    return db.exec(select(UserNotification).where(UserNotification.user_id == user_id)).all()


def _audits(db, action):
    db.expire_all()
    return db.exec(select(AuditLog).where(AuditLog.action == action)).all()


# --- Filing a report ---------------------------------------------------------

def test_student_reports_a_file(client, seed, as_user, db):
    fid = _material(db, seed)
    as_user(seed.student_b_id)
    r = _report(client, fid, "outdated", "  Syllabus changed in 2025  ")
    assert r.status_code == 201, r.text
    assert r.json()["status"] == "open"

    db.expire_all()
    [row] = db.exec(select(MaterialReport)).all()
    assert row.reporter_id == seed.student_b_id and row.material_id == fid
    assert row.reason == "outdated" and row.details == "Syllabus changed in 2025"  # trimmed


def test_blank_details_are_stored_as_none(client, seed, as_user, db):
    fid = _material(db, seed)
    as_user(seed.student_b_id)
    assert _report(client, fid, "duplicate", "   ").status_code == 201
    db.expire_all()
    assert db.exec(select(MaterialReport)).one().details is None


@pytest.mark.parametrize("payload", [
    {"reason": "spam"},                                         # not a reason
    {},                                                         # missing
    {"reason": "other"},                                        # other needs details
    {"reason": "other", "details": "   "},                      # blank counts as none
    {"reason": "wrong", "details": "x" * (REPORT_DETAILS_MAX_LENGTH + 1)},
])
def test_invalid_reports_are_rejected(client, seed, as_user, db, payload):
    fid = _material(db, seed)
    as_user(seed.student_b_id)
    r = client.post(f"/api/v1/files/{fid}/report", json=payload)
    assert r.status_code == 422, r.text


def test_other_with_details_is_accepted(client, seed, as_user, db):
    fid = _material(db, seed)
    as_user(seed.student_b_id)
    assert _report(client, fid, "other", "Pages 4-9 are blank").status_code == 201


def test_reporting_a_missing_file_is_404(client, seed, as_user):
    as_user(seed.student_b_id)
    assert _report(client, uuid4()).status_code == 404


def test_report_requires_sign_in(client, seed, db):
    fid = _material(db, seed)
    assert _report(client, fid).status_code == 401


def test_duplicate_open_report_is_rejected(client, seed, as_user, db):
    fid = _material(db, seed)
    as_user(seed.student_b_id)
    assert _report(client, fid, "wrong").status_code == 201
    r = _report(client, fid, "outdated")  # a different reason is still a duplicate
    assert r.status_code == 409
    db.expire_all()
    assert len(db.exec(select(MaterialReport)).all()) == 1


def test_other_students_can_report_the_same_file(client, seed, as_user, db):
    fid = _material(db, seed)
    as_user(seed.student_b_id)
    assert _report(client, fid).status_code == 201
    as_user(seed.subscriber_id)
    assert _report(client, fid).status_code == 201


def test_student_can_report_again_once_closed(client, seed, as_user, db):
    fid = _material(db, seed)
    as_user(seed.student_b_id)
    rid = _report(client, fid).json()["id"]
    as_user(seed.admin_id)
    assert _dismiss(client, rid).status_code == 200
    as_user(seed.student_b_id)
    assert _report(client, fid).status_code == 201


def test_partial_unique_index_blocks_a_second_open_report(seed, db):
    """The race the endpoint's pre-check can't see: the DB still says no."""
    fid = _material(db, seed)
    db.add(MaterialReport(material_id=fid, reporter_id=seed.student_b_id, reason="wrong"))
    db.commit()
    db.add(MaterialReport(material_id=fid, reporter_id=seed.student_b_id, reason="outdated"))
    with pytest.raises(IntegrityError):
        db.commit()
    db.rollback()
    # ...but closed reports don't count.
    db.add(MaterialReport(material_id=fid, reporter_id=seed.student_b_id, reason="wrong",
                          status="dismissed"))
    db.commit()


def test_race_past_the_check_returns_409(client, seed, as_user, db):
    fid = _material(db, seed)
    as_user(seed.student_b_id)
    assert _report(client, fid).status_code == 201
    # Simulate the second request passing the pre-check before the first committed.
    with patch("routers.reports._has_open_report", return_value=False):
        r = _report(client, fid)
    assert r.status_code == 409


def test_report_rate_limit(client, seed, as_user, db):
    as_user(seed.student_b_id)
    fids = [_material(db, seed, title=f"File {i}") for i in range(11)]
    codes = [_report(client, f).status_code for f in fids]
    assert codes[:10] == [201] * 10
    assert codes[10] == 429


# --- Who can list and close ---------------------------------------------------

def test_student_cannot_list_reports(client, seed, as_user):
    as_user(seed.student_b_id)
    assert client.get("/api/v1/admin/reports").status_code == 403
    assert client.get("/api/v1/admin/reports/count").status_code == 403


def test_student_cannot_resolve_or_dismiss(client, seed, as_user, db):
    fid = _material(db, seed)
    as_user(seed.student_b_id)
    rid = _report(client, fid).json()["id"]
    assert _resolve(client, rid).status_code == 403
    assert _dismiss(client, rid).status_code == 403


@pytest.mark.parametrize("who", ["admin_id", "moderator_id"])
def test_staff_list_open_reports(client, seed, as_user, db, who):
    fid = _material(db, seed, title="Exam 2023")
    as_user(seed.student_b_id)
    _report(client, fid, "copyright", "Scanned from the textbook")
    as_user(seed.subscriber_id)
    _report(client, fid, "wrong")

    as_user(getattr(seed, who))
    reports = _list(client)
    assert len(reports) == 2
    first = reports[0]  # oldest first
    assert first["materialId"] == str(fid) and first["materialTitle"] == "Exam 2023"
    assert first["courseName"] == "Intro to SE"
    assert first["reporter"] == {"id": str(seed.student_b_id), "name": "Student B"}
    assert first["uploader"] == {"id": str(seed.student_a_id), "name": "Student A"}
    assert first["reason"] == "copyright" and first["details"] == "Scanned from the textbook"
    assert first["status"] == "open" and first["resolvedBy"] is None
    assert first["openOnFile"] == 2
    assert first["createdAt"].endswith(("Z", "+00:00"))

    assert client.get("/api/v1/admin/reports/count").json() == {"open": 2}


def test_list_filters_by_status(client, seed, as_user, db):
    f1, f2, f3 = (_material(db, seed, title=t) for t in ("A", "B", "C"))
    as_user(seed.student_b_id)
    r1 = _report(client, f1).json()["id"]
    r2 = _report(client, f2).json()["id"]
    _report(client, f3)
    as_user(seed.admin_id)
    _resolve(client, r1)
    _dismiss(client, r2)

    assert [r["materialTitle"] for r in _list(client)] == ["C"]
    assert [r["materialTitle"] for r in _list(client, "resolved")] == ["A"]
    assert [r["materialTitle"] for r in _list(client, "dismissed")] == ["B"]
    assert len(_list(client, "all")) == 3
    assert client.get("/api/v1/admin/reports?status=bogus").status_code == 422
    assert client.get("/api/v1/admin/reports/count").json() == {"open": 1}


def test_closed_report_shows_who_closed_it(client, seed, as_user, db):
    fid = _material(db, seed)
    as_user(seed.student_b_id)
    rid = _report(client, fid).json()["id"]
    as_user(seed.moderator_id)
    _dismiss(client, rid, note="Looks right to me")
    [r] = _list(client, "dismissed")
    assert r["resolvedBy"] == {"id": str(seed.moderator_id), "name": "Mod User"}
    assert r["resolutionNote"] == "Looks right to me"
    assert r["resolvedAt"] is not None and r["openOnFile"] == 0


# --- Resolve / dismiss ---------------------------------------------------------

def test_resolve_writes_audit_and_notifies_reporter(client, seed, as_user, db):
    fid = _material(db, seed, title="Midterm 2024")
    as_user(seed.student_b_id)
    rid = _report(client, fid, "wrong").json()["id"]

    as_user(seed.admin_id)
    r = _resolve(client, rid, note="Fixed the answer key")
    assert r.status_code == 200, r.text
    assert r.json() == {"status": "resolved", "deletedFile": False, "closed": 1}

    db.expire_all()
    report = db.get(MaterialReport, rid)
    assert report.status == "resolved" and report.resolved_by == seed.admin_id
    assert report.resolution_note == "Fixed the answer key"
    assert db.get(Material, fid) is not None  # file kept

    [audit] = _audits(db, "resolve_report")
    assert audit.actor_id == seed.admin_id and audit.target_type == "report"
    assert audit.target_ids == [rid]
    assert audit.meta_data["targetName"] == "Midterm 2024"
    assert audit.meta_data["reportReason"] == "wrong"
    assert audit.meta_data["note"] == "Fixed the answer key"
    assert audit.meta_data["deletedFile"] is False
    assert _audits(db, "Delete") == []

    [n] = _notifs(db, seed.student_b_id)
    assert n.kind == "report_outcome"
    assert n.link == f"/courses/{seed.course_id}/files/{fid}"
    assert "Midterm 2024" in n.message and "the issue was fixed" in n.message
    assert "Fixed the answer key" in n.message


def test_dismiss_writes_audit_and_notifies_reporter(client, seed, as_user, db):
    fid = _material(db, seed)
    as_user(seed.student_b_id)
    rid = _report(client, fid).json()["id"]
    as_user(seed.moderator_id)
    r = _dismiss(client, rid)
    assert r.status_code == 200 and r.json()["status"] == "dismissed"

    db.expire_all()
    assert db.get(MaterialReport, rid).status == "dismissed"
    [audit] = _audits(db, "dismiss_report")
    assert audit.target_ids == [rid] and audit.meta_data["note"] is None
    [n] = _notifs(db, seed.student_b_id)
    assert "left the file as it is" in n.message and "Note from the team" not in n.message


def test_dismiss_cannot_delete_the_file(client, seed, as_user, db):
    fid = _material(db, seed)
    as_user(seed.student_b_id)
    rid = _report(client, fid).json()["id"]
    as_user(seed.admin_id)
    assert _dismiss(client, rid, delete_file=True).status_code == 400
    db.expire_all()
    assert db.get(MaterialReport, rid).status == "open"
    assert db.get(Material, fid) is not None


def test_closing_twice_is_409(client, seed, as_user, db):
    fid = _material(db, seed)
    as_user(seed.student_b_id)
    rid = _report(client, fid).json()["id"]
    as_user(seed.admin_id)
    assert _resolve(client, rid).status_code == 200
    assert _resolve(client, rid).status_code == 409
    assert _dismiss(client, rid).status_code == 409
    assert len(_audits(db, "resolve_report")) == 1


def test_concurrent_close_waits_for_the_lock_then_gets_409(client, seed, as_user, db):
    """A second close of the same report waits on the row lock and then sees
    it closed, so it can't also notify the reporter or delete the file."""
    fid = _material(db, seed)
    as_user(seed.student_b_id)
    rid = _report(client, fid).json()["id"]
    as_user(seed.admin_id)

    with Session(database.engine) as other:
        # Another staff member's close, still in flight: row locked, uncommitted.
        row = other.exec(
            select(MaterialReport).where(MaterialReport.id == UUID(rid)).with_for_update()
        ).one()
        result = {}
        t = threading.Thread(target=lambda: result.update(r=_resolve(client, rid, delete_file=True)))
        t.start()
        t.join(timeout=1.5)
        assert t.is_alive(), "resolve did not wait for the row lock"
        row.status = "dismissed"
        other.add(row)
        other.commit()
    t.join(timeout=10)
    assert result["r"].status_code == 409
    db.expire_all()
    assert db.get(Material, fid) is not None  # file not deleted
    assert _notifs(db, seed.student_b_id) == []
    assert _audits(db, "resolve_report") == []


def test_concurrent_deletes_via_two_reports_on_one_file_dont_deadlock(client, seed, as_user, db, monkeypatch):
    """Two staff delete the same file through different reports at once. Each
    first holds its own report's lock; without a common lock order they then
    wait on each other's report and Postgres aborts one (500)."""
    import routers.reports as reports_router

    fid = _material(db, seed)
    rids = []
    for student in (seed.student_a_id, seed.student_b_id):
        r = MaterialReport(material_id=fid, reporter_id=student, reason="wrong")
        db.add(r); db.commit(); db.refresh(r)
        rids.append(str(r.id))
    as_user(seed.admin_id)

    # Hold both requests right after their first locks, so they truly overlap.
    barrier = threading.Barrier(2)
    real = reports_router._get_open_report

    def held(session, report_id):
        out = real(session, report_id)
        try:
            barrier.wait(timeout=2)
        except threading.BrokenBarrierError:
            pass  # the other request is queued behind our lock, as it should be
        return out

    monkeypatch.setattr(reports_router, "_get_open_report", held)
    results = {}
    threads = [threading.Thread(target=lambda rid=rid: results.update({rid: _resolve(client, rid, delete_file=True)}))
               for rid in rids]
    for t in threads:
        t.start()
    for t in threads:
        t.join(timeout=20)

    codes = sorted(r.status_code for r in results.values())
    assert codes == [200, 404], codes  # one deletes; the other finds it gone
    db.expire_all()
    assert db.get(Material, fid) is None
    assert len(_audits(db, "resolve_report")) == 1


def test_list_is_paged(client, seed, as_user, db):
    for i in range(5):
        fid = _material(db, seed, title=f"File {i}")
        db.add(MaterialReport(material_id=fid, reporter_id=seed.student_b_id, reason="wrong"))
    db.commit()
    as_user(seed.admin_id)
    pages = [client.get(f"/api/v1/admin/reports?status=open&limit=2&offset={o}").json()
             for o in (0, 2, 4)]
    assert [len(p) for p in pages] == [2, 2, 1]
    ids = [r["id"] for p in pages for r in p]
    assert len(set(ids)) == 5  # no overlap, nothing skipped


def test_closing_a_missing_report_is_404(client, seed, as_user):
    as_user(seed.admin_id)
    assert _resolve(client, uuid4()).status_code == 404
    assert _dismiss(client, uuid4()).status_code == 404


def test_note_too_long_is_rejected(client, seed, as_user, db):
    fid = _material(db, seed)
    as_user(seed.student_b_id)
    rid = _report(client, fid).json()["id"]
    as_user(seed.admin_id)
    assert _resolve(client, rid, note="x" * (REPORT_NOTE_MAX_LENGTH + 1)).status_code == 422


def test_resolve_with_delete_removes_file_and_settles_every_report(client, seed, as_user, db):
    fid = _material(db, seed, title="Leaked exam")
    other = _material(db, seed, title="Fine file")
    as_user(seed.student_b_id)
    rid = _report(client, fid, "copyright").json()["id"]
    other_rid = _report(client, other).json()["id"]
    as_user(seed.subscriber_id)
    _report(client, fid, "wrong")

    as_user(seed.admin_id)
    with patch("routers.files.storage_client") as storage:
        r = _resolve(client, rid, delete_file=True, note="Copyright")
    assert r.status_code == 200, r.text
    assert r.json() == {"status": "resolved", "deletedFile": True, "closed": 2}
    storage.bucket.return_value.blob.assert_called_once_with("materials/m.pdf")
    storage.bucket.return_value.blob.return_value.delete.assert_called_once()

    db.expire_all()
    assert db.get(Material, fid) is None
    # The file's reports went with it; the other file's report is untouched.
    assert db.exec(select(MaterialReport).where(MaterialReport.material_id == fid)).all() == []
    assert db.get(MaterialReport, other_rid).status == "open"

    # Both reporters heard, with no link to a file that's gone.
    for uid in (seed.student_b_id, seed.subscriber_id):
        [n] = _notifs(db, uid)
        assert n.kind == "report_outcome" and n.link is None
        assert "the file was removed" in n.message

    [audit] = _audits(db, "resolve_report")
    assert audit.meta_data["deletedFile"] is True and audit.meta_data["closedReports"] == 2
    [delete_audit] = _audits(db, "Delete")
    assert delete_audit.target_type == "material" and delete_audit.target_ids == [str(fid)]
    assert delete_audit.meta_data == {"targetName": "Leaked exam", "reportId": rid}


def test_resolve_with_delete_survives_blob_failure(client, seed, as_user, db):
    fid = _material(db, seed)
    as_user(seed.student_b_id)
    rid = _report(client, fid).json()["id"]
    as_user(seed.admin_id)
    with patch("routers.files.storage_client") as storage:
        storage.bucket.return_value.blob.return_value.delete.side_effect = RuntimeError("gcs down")
        r = _resolve(client, rid, delete_file=True)
    assert r.status_code == 200
    db.expire_all()
    assert db.get(Material, fid) is None


def test_outcome_email_respects_admin_updates_setting(client, seed, as_user, db, monkeypatch):
    monkeypatch.setenv("RESEND_API_KEY", "re_test")
    monkeypatch.setenv("EMAIL_FROM", "GeeksHub <notify@example.test>")
    monkeypatch.setenv("EMAIL_TOKEN_SECRET", "test-email-token-secret-0123456789abcdef")
    sent = []
    monkeypatch.setattr("utils.notify.send_email",
                        lambda to, subject, html, text, unsub=None: sent.append(to))
    db.add(UserSettings(user_id=seed.student_b_id, notify_admin_updates=True))
    db.commit()

    fid = _material(db, seed)
    as_user(seed.student_b_id)
    rid = _report(client, fid).json()["id"]
    as_user(seed.admin_id)
    _resolve(client, rid)
    assert sent == ["student.b@post.jce.ac.il"]


def test_deleted_reporter_is_skipped_quietly(client, seed, as_user, db):
    fid = _material(db, seed)
    report = MaterialReport(material_id=fid, reporter_id=None, reason="wrong")
    db.add(report); db.commit(); db.refresh(report)
    as_user(seed.admin_id)
    assert _resolve(client, report.id).status_code == 200
    [r] = _list(client, "resolved")
    assert r["reporter"] is None


@pytest.mark.parametrize("language,outcome,expected", [
    ("he", "removed", "הקובץ הוסר."),
    ("ar", "dismissed", "راجعناه وأبقينا الملف كما هو."),
])
def test_outcome_is_localized(language, outcome, expected):
    from utils.notify import _localize
    _, body = render("report_outcome", language,
                     _localize({"title": "X", "outcome": outcome, "note": None}, language))
    assert expected in body and body.endswith(expected)


# --- Account export / purge ----------------------------------------------------

def test_export_includes_my_reports(client, seed, as_user, db):
    fid = _material(db, seed)
    as_user(seed.student_b_id)
    _report(client, fid, "outdated", "old syllabus")
    db.expire_all()
    export = build_export(db, db.get(User, seed.student_b_id))
    [row] = export["reports"]
    assert row["reason"] == "outdated" and row["details"] == "old syllabus"


def test_purge_removes_my_reports_and_keeps_others(client, seed, as_user, db):
    fid = _material(db, seed)
    as_user(seed.student_b_id)
    _report(client, fid)
    as_user(seed.subscriber_id)
    rid = _report(client, fid).json()["id"]
    as_user(seed.moderator_id)
    _dismiss(client, rid)  # closed by the moderator...

    db.expire_all()
    _purge_user_data(db, db.get(User, seed.student_b_id))
    db.commit()
    remaining = db.exec(select(MaterialReport)).all()
    assert [r.reporter_id for r in remaining] == [seed.subscriber_id]

    # ...and when the moderator's account goes, the closed report stays, unattributed.
    moderator = db.get(User, seed.moderator_id)
    _purge_user_data(db, moderator)
    db.delete(moderator)
    db.commit()
    db.expire_all()
    assert db.get(MaterialReport, rid).resolved_by is None
