"""B2: comments / Q&A on a file.

Covers the thread shape (one level of replies), who may edit and delete,
soft delete, notifications to the uploader and the parent's author, the
posting rate limit, account export/purge, and the cascade on file delete.
"""
from datetime import datetime
from uuid import uuid4

import jwt
import pytest
from sqlmodel import select

from models import AuditLog, Material, MaterialComment, User, UserNotification, UserSettings
from routers.account import build_export
from routers.directory import _purge_user_data
from schemas import COMMENT_MAX_LENGTH


@pytest.fixture(autouse=True)
def _no_email(monkeypatch):
    # In-app rows only; B4 tests cover the email path.
    for k in ("RESEND_API_KEY", "EMAIL_FROM", "EMAIL_TOKEN_SECRET"):
        monkeypatch.delenv(k, raising=False)


def _material(db, seed, uploader_id=None, title="Midterm 2024"):
    m = Material(title=title, academic_year=1, material_year=2024, course_id=seed.course_id,
                 lecturer_id=seed.lecturer_id, type_id=seed.type_id,
                 uploader_id=uploader_id or seed.student_a_id, file_url="materials/m.pdf")
    db.add(m); db.commit(); db.refresh(m)
    return m.id


def _post(client, file_id, body="Is question 3 on the exam?", parent_id=None):
    payload = {"body": body}
    if parent_id:
        payload["parent_id"] = str(parent_id)
    return client.post(f"/api/v1/files/{file_id}/comments", json=payload)


def _list(client, file_id):
    r = client.get(f"/api/v1/files/{file_id}/comments")
    assert r.status_code == 200, r.text
    return r.json()


def _notifs(db, user_id):
    db.expire_all()
    return db.exec(select(UserNotification).where(UserNotification.user_id == user_id)).all()


# --- Posting & listing -------------------------------------------------------

def test_post_and_list_top_level_comment(client, seed, as_user, db):
    fid = _material(db, seed)
    as_user(seed.student_b_id)
    r = _post(client, fid, "  Is question 3 on the exam?  ")
    assert r.status_code == 201, r.text
    c = r.json()
    assert c["body"] == "Is question 3 on the exam?"  # trimmed
    assert c["author"] == {"id": str(seed.student_b_id), "name": "Student B"}
    assert c["isUploader"] is False
    assert c["canEdit"] is True and c["canDelete"] is True
    assert c["parentId"] is None and c["replies"] == []

    [listed] = _list(client, fid)
    assert listed["id"] == c["id"]


def test_uploader_is_flagged(client, seed, as_user, db):
    fid = _material(db, seed, uploader_id=seed.student_a_id)
    as_user(seed.student_a_id)
    c = _post(client, fid).json()
    assert c["isUploader"] is True and c["isStaff"] is False


@pytest.mark.parametrize("who", ["moderator_id", "admin_id"])
def test_staff_authors_are_flagged(client, seed, as_user, db, who):
    fid = _material(db, seed)
    as_user(getattr(seed, who))
    _post(client, fid)
    as_user(seed.student_b_id)
    [listed] = _list(client, fid)
    assert listed["isStaff"] is True and listed["isUploader"] is False


def test_list_orders_oldest_first_and_nests_replies(client, seed, as_user, db):
    fid = _material(db, seed)
    as_user(seed.student_b_id)
    first = _post(client, fid, "first").json()
    second = _post(client, fid, "second").json()
    as_user(seed.student_a_id)
    reply = _post(client, fid, "reply to first", parent_id=first["id"]).json()
    assert reply["parentId"] == first["id"]

    as_user(seed.moderator_id)
    listed = _list(client, fid)
    assert [c["id"] for c in listed] == [first["id"], second["id"]]
    assert [r["id"] for r in listed[0]["replies"]] == [reply["id"]]
    # A viewer who is not the author can't edit; staff can delete.
    assert listed[0]["canEdit"] is False and listed[0]["canDelete"] is True


def test_reply_to_a_reply_is_rejected(client, seed, as_user, db):
    fid = _material(db, seed)
    as_user(seed.student_b_id)
    top = _post(client, fid).json()
    reply = _post(client, fid, "reply", parent_id=top["id"]).json()
    r = _post(client, fid, "nested", parent_id=reply["id"])
    assert r.status_code == 400


def test_reply_parent_must_be_on_the_same_file(client, seed, as_user, db):
    fid = _material(db, seed)
    other = _material(db, seed, title="Other file")
    as_user(seed.student_b_id)
    top = _post(client, other).json()
    assert _post(client, fid, "reply", parent_id=top["id"]).status_code == 404
    assert _post(client, fid, "reply", parent_id=uuid4()).status_code == 404


def test_cannot_reply_to_a_deleted_comment(client, seed, as_user, db):
    fid = _material(db, seed)
    as_user(seed.student_b_id)
    top = _post(client, fid).json()
    client.delete(f"/api/v1/comments/{top['id']}")
    assert _post(client, fid, "reply", parent_id=top["id"]).status_code == 404


@pytest.mark.parametrize("body", ["", "   \n\t ", "x" * (COMMENT_MAX_LENGTH + 1)])
def test_body_validation(client, seed, as_user, db, body):
    fid = _material(db, seed)
    as_user(seed.student_b_id)
    assert _post(client, fid, body).status_code == 422


def test_body_at_max_length_is_accepted(client, seed, as_user, db):
    fid = _material(db, seed)
    as_user(seed.student_b_id)
    assert _post(client, fid, "x" * COMMENT_MAX_LENGTH).status_code == 201


def test_unknown_file_is_404(client, seed, as_user):
    as_user(seed.student_b_id)
    assert client.get(f"/api/v1/files/{uuid4()}/comments").status_code == 404
    assert _post(client, uuid4()).status_code == 404


def test_requires_authentication(client, seed, db):
    fid = _material(db, seed)
    assert client.get(f"/api/v1/files/{fid}/comments").status_code == 401
    assert _post(client, fid).status_code == 401


def test_posting_is_rate_limited(client, seed, as_user, db):
    fid = _material(db, seed)
    as_user(seed.student_b_id)
    codes = [_post(client, fid, f"comment {i}").status_code for i in range(11)]
    assert codes[:10] == [201] * 10
    assert codes[10] == 429


def test_rate_limit_is_per_user_across_files(client, seed, as_user, db):
    # One budget per user for all files: spreading posts over files doesn't
    # get around it (a plain limit is keyed by URL, i.e. per file).
    # The limiter buckets by the token's `sub` (read unverified), so give each
    # user a token; auth itself is still overridden by as_user.
    def bearer(sub):
        return {"Authorization": "Bearer " + jwt.encode({"sub": sub}, "x" * 32, algorithm="HS256")}

    fids = [_material(db, seed, title=f"File {i}") for i in range(11)]
    as_user(seed.student_b_id)
    client.headers.update(bearer("auth0|student-b"))
    codes = [_post(client, f).status_code for f in fids]
    assert codes[:10] == [201] * 10
    assert codes[10] == 429
    # Another user still has their own budget.
    as_user(seed.student_a_id)
    client.headers.update(bearer("auth0|student-a"))
    try:
        assert _post(client, fids[0]).status_code == 201
    finally:
        client.headers.pop("Authorization", None)


# --- Editing -----------------------------------------------------------------

def test_author_can_edit(client, seed, as_user, db):
    fid = _material(db, seed)
    as_user(seed.student_b_id)
    c = _post(client, fid).json()
    r = client.patch(f"/api/v1/comments/{c['id']}", json={"body": "Edited question"})
    assert r.status_code == 200, r.text
    assert r.json()["body"] == "Edited question"
    assert r.json()["editedAt"] is not None


def test_edit_with_same_body_does_not_mark_edited(client, seed, as_user, db):
    fid = _material(db, seed)
    as_user(seed.student_b_id)
    c = _post(client, fid, "same").json()
    r = client.patch(f"/api/v1/comments/{c['id']}", json={"body": " same "})
    assert r.status_code == 200
    assert r.json()["editedAt"] is None


@pytest.mark.parametrize("who", ["student_a_id", "moderator_id", "admin_id"])
def test_only_the_author_can_edit(client, seed, as_user, db, who):
    fid = _material(db, seed)
    as_user(seed.student_b_id)
    c = _post(client, fid).json()
    as_user(getattr(seed, who))
    assert client.patch(f"/api/v1/comments/{c['id']}", json={"body": "hijack"}).status_code == 403


def test_cannot_edit_a_deleted_comment(client, seed, as_user, db):
    fid = _material(db, seed)
    as_user(seed.student_b_id)
    c = _post(client, fid).json()
    client.delete(f"/api/v1/comments/{c['id']}")
    assert client.patch(f"/api/v1/comments/{c['id']}", json={"body": "back"}).status_code == 404


# --- Deleting ----------------------------------------------------------------

def test_author_delete_is_soft_and_hidden_without_replies(client, seed, as_user, db):
    fid = _material(db, seed)
    as_user(seed.student_b_id)
    c = _post(client, fid, "secret").json()
    assert client.delete(f"/api/v1/comments/{c['id']}").status_code == 204

    db.expire_all()
    row = db.get(MaterialComment, c["id"])
    assert row is not None and row.deleted_at is not None and row.body == ""
    assert _list(client, fid) == []
    # Second delete: already gone
    assert client.delete(f"/api/v1/comments/{c['id']}").status_code == 404
    # Self-deletes are not audited
    assert db.exec(select(AuditLog)).all() == []


def test_deleted_comment_with_replies_shows_placeholder(client, seed, as_user, db):
    fid = _material(db, seed)
    as_user(seed.student_b_id)
    top = _post(client, fid, "the question").json()
    as_user(seed.student_a_id)
    reply = _post(client, fid, "the answer", parent_id=top["id"]).json()
    as_user(seed.student_b_id)
    client.delete(f"/api/v1/comments/{top['id']}")

    [listed] = _list(client, fid)
    assert listed["deleted"] is True
    assert listed["body"] is None and listed["author"] is None
    assert listed["canEdit"] is False and listed["canDelete"] is False
    assert [r["id"] for r in listed["replies"]] == [reply["id"]]

    # Once the last reply goes too, the whole thread disappears.
    as_user(seed.student_a_id)
    client.delete(f"/api/v1/comments/{reply['id']}")
    assert _list(client, fid) == []


@pytest.mark.parametrize("who", ["moderator_id", "admin_id"])
def test_staff_can_delete_and_it_is_audited(client, seed, as_user, db, who):
    fid = _material(db, seed)
    as_user(seed.student_b_id)
    c = _post(client, fid).json()
    as_user(getattr(seed, who))
    assert client.delete(f"/api/v1/comments/{c['id']}").status_code == 204

    db.expire_all()
    [log] = db.exec(select(AuditLog)).all()
    assert log.actor_id == getattr(seed, who)
    assert log.action == "Delete" and log.target_type == "comment"
    assert log.target_ids == [c["id"]]
    assert log.meta_data["authorId"] == str(seed.student_b_id)


def test_other_students_cannot_delete(client, seed, as_user, db):
    fid = _material(db, seed)
    as_user(seed.student_b_id)
    c = _post(client, fid).json()
    as_user(seed.student_a_id)  # even the uploader of the file
    assert client.delete(f"/api/v1/comments/{c['id']}").status_code == 403


# --- Notifications -----------------------------------------------------------

def test_top_level_comment_notifies_uploader(client, seed, as_user, db):
    fid = _material(db, seed, uploader_id=seed.student_a_id, title="Midterm 2024")
    as_user(seed.student_b_id)
    _post(client, fid, "Is question 3 on the exam?")

    [n] = _notifs(db, seed.student_a_id)
    assert n.kind == "comment_on_upload"
    assert "Student B" in n.message and "Midterm 2024" in n.message
    assert "Is question 3 on the exam?" in n.message
    assert n.link == f"/courses/{seed.course_id}/files/{fid}?tab=discussion"
    assert _notifs(db, seed.student_b_id) == []


def test_uploader_commenting_on_own_file_notifies_nobody(client, seed, as_user, db):
    fid = _material(db, seed, uploader_id=seed.student_a_id)
    as_user(seed.student_a_id)
    _post(client, fid)
    db.expire_all()
    assert db.exec(select(UserNotification)).all() == []


def test_reply_notifies_parent_author_and_uploader(client, seed, as_user, db):
    fid = _material(db, seed, uploader_id=seed.student_a_id)
    as_user(seed.student_b_id)
    top = _post(client, fid).json()
    as_user(seed.subscriber_id)
    _post(client, fid, "Yes it is", parent_id=top["id"])

    assert sorted(n.kind for n in _notifs(db, seed.student_b_id)) == ["comment_reply"]
    # Uploader: one for B's question, one for the reply
    assert sorted(n.kind for n in _notifs(db, seed.student_a_id)) == ["comment_on_upload", "comment_on_upload"]
    assert _notifs(db, seed.subscriber_id) == []


def test_uploader_replying_notifies_parent_author_only(client, seed, as_user, db):
    fid = _material(db, seed, uploader_id=seed.student_a_id)
    as_user(seed.student_b_id)
    top = _post(client, fid).json()
    as_user(seed.student_a_id)
    _post(client, fid, "Answer from the uploader", parent_id=top["id"])

    assert [n.kind for n in _notifs(db, seed.student_b_id)] == ["comment_reply"]
    # Only the earlier notification about B's question
    assert [n.kind for n in _notifs(db, seed.student_a_id)] == ["comment_on_upload"]


def test_reply_when_parent_author_is_the_uploader_notifies_once(client, seed, as_user, db):
    fid = _material(db, seed, uploader_id=seed.student_a_id)
    as_user(seed.student_a_id)
    top = _post(client, fid).json()
    as_user(seed.student_b_id)
    _post(client, fid, "reply", parent_id=top["id"])
    assert [n.kind for n in _notifs(db, seed.student_a_id)] == ["comment_reply"]


def test_replying_to_your_own_comment_notifies_only_uploader(client, seed, as_user, db):
    fid = _material(db, seed, uploader_id=seed.student_a_id)
    as_user(seed.student_b_id)
    top = _post(client, fid).json()
    _post(client, fid, "follow-up", parent_id=top["id"])
    assert _notifs(db, seed.student_b_id) == []
    assert len(_notifs(db, seed.student_a_id)) == 2


def test_long_comment_is_excerpted_in_notification(client, seed, as_user, db):
    fid = _material(db, seed)
    as_user(seed.student_b_id)
    _post(client, fid, "word " * 200)
    [n] = _notifs(db, seed.student_a_id)
    assert n.message.endswith("…")
    assert len(n.message) < 300


def test_notification_is_localized(client, seed, as_user, db):
    db.add(UserSettings(user_id=seed.student_a_id, language="he")); db.commit()
    fid = _material(db, seed)
    as_user(seed.student_b_id)
    _post(client, fid)
    [n] = _notifs(db, seed.student_a_id)
    assert n.title == "תגובה חדשה על ההעלאה שלך"


def test_comment_emails_follow_notify_comments(client, seed, as_user, db, monkeypatch):
    monkeypatch.setenv("RESEND_API_KEY", "re_test")
    monkeypatch.setenv("EMAIL_FROM", "GeeksHub <notify@example.test>")
    monkeypatch.setenv("EMAIL_TOKEN_SECRET", "test-email-token-secret-0123456789abcdef")
    sent = []
    monkeypatch.setattr("utils.notify.send_email", lambda to, *a, **k: sent.append(to))

    fid = _material(db, seed, uploader_id=seed.student_a_id)
    as_user(seed.student_b_id)
    _post(client, fid)
    assert sent == ["student.a@post.jce.ac.il"]

    db.add(UserSettings(user_id=seed.student_a_id, notify_comments=False)); db.commit()
    _post(client, fid, "another")
    assert sent == ["student.a@post.jce.ac.il"]  # no second email
    assert len(_notifs(db, seed.student_a_id)) == 2  # but still in-app


# --- Account export / purge, file delete --------------------------------------

def test_export_includes_own_comments(client, seed, as_user, db):
    fid = _material(db, seed)
    as_user(seed.student_b_id)
    _post(client, fid, "mine")
    as_user(seed.student_a_id)
    _post(client, fid, "not mine")

    db.expire_all()
    export = build_export(db, db.get(User, seed.student_b_id))
    assert [c["body"] for c in export["comments"]] == ["mine"]


def test_purge_anonymizes_comments_and_keeps_replies(client, seed, as_user, db):
    fid = _material(db, seed, uploader_id=seed.student_a_id)
    as_user(seed.student_b_id)
    top = _post(client, fid, "personal question").json()
    as_user(seed.subscriber_id)
    reply = _post(client, fid, "answer", parent_id=top["id"]).json()

    db.expire_all()
    _purge_user_data(db, db.get(User, seed.student_b_id))
    db.delete(db.get(User, seed.student_b_id))
    db.commit()

    db.expire_all()
    row = db.get(MaterialComment, top["id"])
    assert row.user_id is None and row.body == "" and row.deleted_at is not None

    as_user(seed.subscriber_id)
    [listed] = _list(client, fid)
    assert listed["deleted"] is True and listed["author"] is None
    assert [r["id"] for r in listed["replies"]] == [reply["id"]]


def test_purge_keeps_original_deleted_at(client, seed, as_user, db):
    fid = _material(db, seed)
    long_ago = datetime(2025, 1, 1)
    db.add(MaterialComment(material_id=fid, user_id=seed.student_b_id, body="",
                           deleted_at=long_ago))
    db.commit()
    db.expire_all()
    _purge_user_data(db, db.get(User, seed.student_b_id))
    db.commit()
    db.expire_all()
    [row] = db.exec(select(MaterialComment)).all()
    assert row.deleted_at.replace(tzinfo=None) == long_ago


def test_deleting_the_file_removes_its_comments(client, seed, as_user, db):
    fid = _material(db, seed)
    as_user(seed.student_b_id)
    top = _post(client, fid).json()
    _post(client, fid, "reply", parent_id=top["id"])

    db.expire_all()
    db.delete(db.get(Material, fid))
    db.commit()
    db.expire_all()
    assert db.exec(select(MaterialComment)).all() == []


def test_purging_the_uploader_removes_comments_on_their_files(client, seed, as_user, db):
    fid = _material(db, seed, uploader_id=seed.student_a_id)
    as_user(seed.student_b_id)
    _post(client, fid)
    db.expire_all()
    _purge_user_data(db, db.get(User, seed.student_a_id))
    db.commit()
    db.expire_all()
    assert db.exec(select(MaterialComment)).all() == []
