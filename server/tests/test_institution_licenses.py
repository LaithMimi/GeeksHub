"""Institution-wide AI licenses: a license for an email domain gives its
students the AI companion for a date range, capped per student per month.
Moderators manage licenses; every change is audited. Gemini is mocked.
"""
from datetime import date, timedelta
from types import SimpleNamespace
from unittest.mock import MagicMock
from uuid import uuid4

import pytest
from sqlmodel import select

from models import AiUsage, AuditLog, InstitutionLicense, Material, User
from utils.ai_access import month_start, reserve_ai_message, utc_today

CHAT = "/api/v1/assistant/chat"
LICENSES = "/api/v1/licenses"
DOMAIN = "post.jce.ac.il"


@pytest.fixture()
def gemini(monkeypatch):
    """A Gemini that answers "ok"; set .fail = True to make the call raise."""
    state = SimpleNamespace(fail=False, calls=0)

    def _send(chat, message):
        state.calls += 1
        if state.fail:
            raise RuntimeError("gemini down")
        return SimpleNamespace(text="ok", function_calls=None)

    monkeypatch.setattr("routers.ai.client", MagicMock(name="gemini-client"))
    monkeypatch.setattr("routers.ai._send_chat_message_with_retry", _send)
    return state


def _material(db, seed):
    m = Material(title="Lecture 1", academic_year=1, material_year=2024, course_id=seed.course_id,
                 lecturer_id=seed.lecturer_id, type_id=seed.type_id,
                 uploader_id=seed.student_a_id, file_url="materials/m.pdf")
    db.add(m); db.commit(); db.refresh(m)
    return m.id


def _license(db, *, domain=DOMAIN, starts=-30, ends=30, quota=None, name="Student Council"):
    today = utc_today()
    lic = InstitutionLicense(name=name, email_domain=domain,
                             starts_on=today + timedelta(days=starts),
                             ends_on=today + timedelta(days=ends), monthly_ai_quota=quota)
    db.add(lic); db.commit(); db.refresh(lic)
    return lic.id


def _chat(client, file_id=None):
    return client.post(CHAT, json={"fileId": str(file_id or uuid4()), "message": "explain slide 3"})


def _used(db, user_id):
    db.expire_all()
    row = db.get(AiUsage, (user_id, month_start(utc_today())))
    return row.messages if row else 0


def _body(**over):
    today = utc_today()
    body = {"name": "JCE Student Council 2026-27", "email_domain": DOMAIN,
            "starts_on": today.isoformat(), "ends_on": (today + timedelta(days=364)).isoformat(),
            "monthly_ai_quota": 200}
    body.update(over)
    return body


# --- Access ---------------------------------------------------------------

def test_lic_001_active_license_unlocks_ai_for_domain_students(client, seed, as_user, db):
    as_user(seed.student_a_id)
    assert _chat(client).status_code == 402
    _license(db)
    assert _chat(client).status_code == 404  # past the gate; file doesn't exist


@pytest.mark.parametrize("starts,ends", [(1, 30), (-30, -1)], ids=["scheduled", "expired"])
def test_lic_002_inactive_license_does_not_unlock(client, seed, as_user, db, starts, ends):
    _license(db, starts=starts, ends=ends)
    as_user(seed.student_a_id)
    assert _chat(client).status_code == 402


def test_lic_003_license_covers_first_and_last_day(client, seed, as_user, db):
    as_user(seed.student_a_id)
    _license(db, starts=0, ends=0)  # a one-day license: today is both first and last day
    assert _chat(client).status_code == 404


def test_lic_004_license_for_another_domain_does_not_unlock(client, seed, as_user, db):
    _license(db, domain="mail.other.ac.il")
    as_user(seed.student_a_id)
    assert _chat(client).status_code == 402


def test_lic_005_domain_match_is_exact_not_suffix(client, seed, as_user, db):
    # "jce.ac.il" must not cover "...@post.jce.ac.il".
    _license(db, domain="jce.ac.il")
    as_user(seed.student_a_id)
    assert _chat(client).status_code == 402


def test_lic_006_me_reports_license_entitlement(client, seed, as_user, db):
    as_user(seed.student_a_id)
    me = client.get("/api/v1/me").json()
    assert me["has_ai_access"] is False
    assert me["ai_access_source"] is None
    assert me["ai_messages_used"] == 0

    _license(db, quota=50)
    me = client.get("/api/v1/me").json()
    assert me["has_ai_access"] is True
    assert me["ai_access_source"] == "license"
    assert me["ai_monthly_quota"] == 50
    assert me["is_subscribed"] is False


@pytest.mark.parametrize("who,source", [("moderator_id", "staff"), ("subscriber_id", "subscription")])
def test_lic_007_staff_and_subscribers_keep_uncapped_access(client, seed, as_user, db, who, source):
    _license(db, quota=1)
    as_user(getattr(seed, who))
    me = client.get("/api/v1/me").json()
    assert me["ai_access_source"] == source
    assert me["ai_monthly_quota"] is None


# --- Quota and counting ---------------------------------------------------

def test_lic_010_quota_blocks_after_limit(client, seed, as_user, db, gemini):
    _license(db, quota=2)
    file_id = _material(db, seed)
    as_user(seed.student_a_id)

    assert _chat(client, file_id).status_code == 200
    assert _chat(client, file_id).status_code == 200
    r = _chat(client, file_id)
    assert r.status_code == 429
    assert "this month" in r.json()["detail"]
    assert gemini.calls == 2  # the blocked message never reached Gemini
    assert _used(db, seed.student_a_id) == 2
    assert client.get("/api/v1/me").json()["ai_messages_used"] == 2


def test_lic_011_quota_is_per_student(client, seed, as_user, db, gemini):
    _license(db, quota=1)
    file_id = _material(db, seed)
    as_user(seed.student_a_id)
    assert _chat(client, file_id).status_code == 200
    assert _chat(client, file_id).status_code == 429
    as_user(seed.student_b_id)
    assert _chat(client, file_id).status_code == 200


def test_lic_012_last_month_usage_does_not_count(client, seed, as_user, db, gemini):
    _license(db, quota=1)
    last_month = month_start(month_start(utc_today()) - timedelta(days=1))
    db.add(AiUsage(user_id=seed.student_a_id, month=last_month, messages=1)); db.commit()
    as_user(seed.student_a_id)
    assert _chat(client, _material(db, seed)).status_code == 200


def test_lic_013_failed_ai_call_is_refunded(client, seed, as_user, db, gemini):
    _license(db, quota=1)
    file_id = _material(db, seed)
    as_user(seed.student_a_id)
    gemini.fail = True
    assert _chat(client, file_id).status_code == 503
    assert _used(db, seed.student_a_id) == 0
    gemini.fail = False
    assert _chat(client, file_id).status_code == 200


def test_lic_014_missing_file_does_not_count(client, seed, as_user, db):
    _license(db, quota=1)
    as_user(seed.student_a_id)
    assert _chat(client).status_code == 404
    assert _used(db, seed.student_a_id) == 0


def test_lic_015_uncapped_users_are_still_counted(client, seed, as_user, db, gemini):
    file_id = _material(db, seed)
    as_user(seed.subscriber_id)
    for _ in range(3):
        assert _chat(client, file_id).status_code == 200
    assert _used(db, seed.subscriber_id) == 3


def test_lic_016_reserve_stops_exactly_at_quota(db, seed):
    assert reserve_ai_message(db, seed.student_a_id, 2) is True
    assert reserve_ai_message(db, seed.student_a_id, 2) is True
    assert reserve_ai_message(db, seed.student_a_id, 2) is False
    assert reserve_ai_message(db, seed.student_a_id, None) is True  # uncapped always counts
    assert _used(db, seed.student_a_id) == 3


def test_lic_017_deleting_a_user_deletes_their_usage(db, seed):
    reserve_ai_message(db, seed.student_b_id, None)
    db.delete(db.get(User, seed.student_b_id)); db.commit()
    assert db.exec(select(AiUsage).where(AiUsage.user_id == seed.student_b_id)).all() == []


# --- Moderator API --------------------------------------------------------

def test_lic_020_moderator_creates_license_with_audit(client, seed, as_user, db):
    as_user(seed.moderator_id)
    r = client.post(LICENSES, json=_body(email_domain="  @POST.JCE.AC.IL "))
    assert r.status_code == 201, r.text
    body = r.json()
    assert body["email_domain"] == DOMAIN
    assert body["status"] == "active"
    assert body["monthly_ai_quota"] == 200

    log = db.exec(select(AuditLog).where(AuditLog.action == "create_license")).one()
    assert log.target_type == "license"
    assert log.target_ids == [body["id"]]
    assert log.actor_id == seed.moderator_id
    assert log.meta_data["email_domain"] == DOMAIN

    assert [l["id"] for l in client.get(LICENSES).json()] == [body["id"]]


@pytest.mark.parametrize("over", [
    {"email_domain": "not a domain"},
    {"email_domain": "jce"},
    {"name": "   "},
    {"monthly_ai_quota": 0},
    {"ends_on": "2020-01-01"},
], ids=["spaces", "no-tld", "blank-name", "zero-quota", "ends-before-start"])
def test_lic_021_invalid_create_is_rejected(client, seed, as_user, db, over):
    as_user(seed.moderator_id)
    assert client.post(LICENSES, json=_body(**over)).status_code == 422
    assert db.exec(select(InstitutionLicense)).all() == []


def test_lic_022_overlapping_license_for_same_domain_is_refused(client, seed, as_user, db):
    as_user(seed.moderator_id)
    today = utc_today()
    assert client.post(LICENSES, json=_body()).status_code == 201
    later = (today + timedelta(days=100)).isoformat()
    assert client.post(LICENSES, json=_body(starts_on=later)).status_code == 409
    # Back-to-back is fine, and so is the same dates on another domain.
    next_year = today + timedelta(days=365)
    assert client.post(LICENSES, json=_body(starts_on=next_year.isoformat(),
                                            ends_on=(next_year + timedelta(days=364)).isoformat())).status_code == 201
    assert client.post(LICENSES, json=_body(email_domain="other.ac.il")).status_code == 201


def test_lic_023_patch_extends_recaps_and_audits(client, seed, as_user, db):
    lic_id = _license(db, quota=10)
    as_user(seed.moderator_id)
    new_end = (utc_today() + timedelta(days=200)).isoformat()

    r = client.patch(f"{LICENSES}/{lic_id}", json={"ends_on": new_end, "monthly_ai_quota": None})
    assert r.status_code == 200, r.text
    assert r.json()["ends_on"] == new_end
    assert r.json()["monthly_ai_quota"] is None  # explicit null removes the cap

    log = db.exec(select(AuditLog).where(AuditLog.action == "update_license")).one()
    assert log.meta_data["before"] == {"ends_on": (utc_today() + timedelta(days=30)).isoformat(),
                                       "monthly_ai_quota": 10}
    assert log.meta_data["after"]["monthly_ai_quota"] is None

    # Omitting a field leaves it alone; a no-op patch writes no audit entry.
    r = client.patch(f"{LICENSES}/{lic_id}", json={"name": "Student Council"})
    assert r.status_code == 200
    assert len(db.exec(select(AuditLog).where(AuditLog.action == "update_license")).all()) == 1


def test_lic_024_ending_a_license_early_relocks_ai(client, seed, as_user, db):
    lic_id = _license(db)
    as_user(seed.student_a_id)
    assert _chat(client).status_code == 404

    as_user(seed.moderator_id)
    yesterday = (utc_today() - timedelta(days=1)).isoformat()
    r = client.patch(f"{LICENSES}/{lic_id}", json={"ends_on": yesterday})
    assert r.status_code == 200
    assert r.json()["status"] == "expired"

    as_user(seed.student_a_id)
    assert _chat(client).status_code == 402


def test_lic_025_patch_validates_merged_dates_and_overlap(client, seed, as_user, db):
    first = _license(db, starts=-30, ends=30)
    second = _license(db, starts=31, ends=90)
    as_user(seed.moderator_id)
    assert client.patch(f"{LICENSES}/{second}", json={"starts_on": utc_today().isoformat()}).status_code == 409
    past = (utc_today() - timedelta(days=60)).isoformat()
    assert client.patch(f"{LICENSES}/{first}", json={"ends_on": past}).status_code == 422
    assert client.patch(f"{LICENSES}/{first}", json={"name": None}).status_code == 422
    assert client.patch(f"{LICENSES}/{uuid4()}", json={"name": "x"}).status_code == 404


def test_lic_026_usage_report(client, seed, as_user, db):
    lic_id = _license(db, quota=5)
    month = month_start(utc_today())
    db.add(AiUsage(user_id=seed.student_a_id, month=month, messages=5))
    db.add(AiUsage(user_id=seed.student_b_id, month=month, messages=2))
    db.add(AiUsage(user_id=seed.moderator_id, month=month, messages=40))  # staff: not a student
    db.add(AiUsage(user_id=seed.student_b_id, month=month_start(month - timedelta(days=1)), messages=9))
    db.commit()

    as_user(seed.moderator_id)
    r = client.get(f"{LICENSES}/{lic_id}/usage")
    assert r.status_code == 200, r.text
    assert r.json() == {
        "license_id": str(lic_id), "month": month.isoformat(),
        "eligible_students": 3,  # student_a, student_b, subscriber
        "active_students": 2, "ai_messages": 7, "students_at_quota": 1,
    }

    last = month_start(month - timedelta(days=1))
    r = client.get(f"{LICENSES}/{lic_id}/usage", params={"month": last.strftime("%Y-%m")})
    assert r.json()["ai_messages"] == 9
    assert client.get(f"{LICENSES}/{lic_id}/usage", params={"month": "2026-13"}).status_code == 422


def test_lic_027_usage_report_without_cap_has_no_one_at_quota(client, seed, as_user, db):
    lic_id = _license(db, quota=None)
    db.add(AiUsage(user_id=seed.student_a_id, month=month_start(utc_today()), messages=500)); db.commit()
    as_user(seed.moderator_id)
    assert client.get(f"{LICENSES}/{lic_id}/usage").json()["students_at_quota"] == 0


@pytest.mark.parametrize("who", ["admin_id", "student_a_id", "subscriber_id"])
def test_lic_028_only_moderators_manage_licenses(client, seed, as_user, db, who):
    lic_id = _license(db)
    as_user(getattr(seed, who))
    assert client.get(LICENSES).status_code == 403
    assert client.post(LICENSES, json=_body(email_domain="other.ac.il")).status_code == 403
    assert client.patch(f"{LICENSES}/{lic_id}", json={"name": "x"}).status_code == 403
    assert client.get(f"{LICENSES}/{lic_id}/usage").status_code == 403
    assert len(db.exec(select(InstitutionLicense)).all()) == 1
