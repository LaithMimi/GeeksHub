"""A3 — GET /api/v1/me/export and DELETE /api/v1/me.

Auth0 is mocked at the boundary (routers.auth.get_auth0_admin and
_auth0_id_if_password_valid); the purge, guards, cookie handling and rate
limits run for real against the test database.
"""
import json
from unittest.mock import MagicMock

import pytest
from sqlmodel import select

import routers.auth as auth_module
from main import app
from models import (
    User, Material, FileRequest, UserNote, UserTask, PointsTransaction,
    UserNotification, UserSettings, FileViewingSession,
)

EXPORT = "/api/v1/me/export"
ME = "/api/v1/me"


@pytest.fixture()
def auth0(monkeypatch):
    admin = MagicMock(name="MockAuth0Admin")
    monkeypatch.setattr(auth_module, "get_auth0_admin", lambda: admin)
    return admin


@pytest.fixture()
def password_ok(monkeypatch):
    """Password check succeeds only for 'Right#Pass1', and returns the identity
    that owns the email (like a real Auth0 login would)."""
    calls = []

    def fake(email, password):
        calls.append(email)
        if password != "Right#Pass1":
            return None
        return {
            "student.a@post.jce.ac.il": "auth0|student-a",
            "student.b@post.jce.ac.il": "auth0|student-b",
            "admin@post.jce.ac.il": "auth0|admin",
            "mod@post.jce.ac.il": "auth0|moderator",
        }.get(email)

    monkeypatch.setattr(auth_module, "_auth0_id_if_password_valid", fake)
    return calls


def _delete(client, **body):
    return client.request("DELETE", ME, json=body)


def _add_material(db, seed, uploader_id, title, file_url):
    m = Material(title=title, academic_year=1, material_year=2024, course_id=seed.course_id,
                 lecturer_id=seed.lecturer_id, type_id=seed.type_id, uploader_id=uploader_id,
                 file_url=file_url)
    db.add(m); db.commit(); db.refresh(m)
    return m


def _populate(db, seed, user_id, tag):
    m = _add_material(db, seed, user_id, f"{tag} upload", f"materials/{tag}.pdf")
    db.add(FileRequest(user_id=user_id, course_id=seed.course_id, type_id=seed.type_id,
                       title=f"{tag} request", academic_year=1, material_year=2024,
                       file_url=f"pending/{tag}.pdf", lecturer_id=seed.lecturer_id,
                       admin_note="private moderator note"))
    db.add(UserNote(user_id=user_id, file_id=m.id, content=f"{tag} note"))
    db.add(UserTask(user_id=user_id, title=f"{tag} task", date="2026-12-06"))
    db.add(PointsTransaction(user_id=user_id, amount=10, action="test", reason=f"{tag} points"))
    db.add(UserNotification(user_id=user_id, title=f"{tag} notif", message="hi"))
    db.add(UserSettings(user_id=user_id, language="he"))
    db.add(FileViewingSession(user_id=user_id, file_id=m.id, course_id=seed.course_id))
    db.commit()
    return m


# --- auth ---

def test_export_requires_auth(client, seed):
    assert client.get(EXPORT).status_code == 401


def test_delete_requires_auth(client, seed, auth0):
    r = _delete(client, password="Right#Pass1")
    assert r.status_code == 401
    auth0.users.delete.assert_not_called()


# --- export ---

def test_export_contains_only_the_callers_rows(client, seed, db, as_user):
    _populate(db, seed, seed.student_a_id, "alpha")
    _populate(db, seed, seed.student_b_id, "bravo")
    as_user(seed.student_a_id)

    r = client.get(EXPORT)
    assert r.status_code == 200, r.text
    disposition = r.headers["content-disposition"]
    assert disposition.startswith('attachment; filename="geekshub-export-')
    assert disposition.endswith('.json"')

    data = r.json()
    assert data["profile"]["id"] == str(seed.student_a_id)
    assert data["profile"]["email"] == "student.a@post.jce.ac.il"
    for key in ("uploads", "fileRequests", "notes", "tasks", "pointsTransactions",
                "notifications", "settings", "viewingSessions"):
        assert len(data[key]) == 1, key

    blob = json.dumps(data)
    assert "alpha" in blob
    assert "bravo" not in blob
    assert "student.b@" not in blob
    # Moderator-only note on the file request is not part of the user's export.
    assert "admin_note" not in data["fileRequests"][0]
    assert "private moderator note" not in blob


def test_export_is_rate_limited(client, seed, as_user):
    as_user(seed.student_a_id)
    codes = [client.get(EXPORT).status_code for _ in range(6)]
    assert codes[:5] == [200] * 5
    assert codes[5] == 429


# --- delete ---

def test_delete_removes_rows_calls_auth0_and_clears_cookie(client, seed, db, as_user, auth0, password_ok):
    _populate(db, seed, seed.student_a_id, "alpha")
    other = _populate(db, seed, seed.student_b_id, "bravo")
    as_user(seed.student_a_id)

    r = _delete(client, password="Right#Pass1")
    assert r.status_code == 204, r.text

    db.expire_all()
    assert db.get(User, seed.student_a_id) is None
    for model, col in ((Material, Material.uploader_id), (FileRequest, FileRequest.user_id),
                       (UserNote, UserNote.user_id), (UserTask, UserTask.user_id),
                       (PointsTransaction, PointsTransaction.user_id),
                       (UserNotification, UserNotification.user_id),
                       (UserSettings, UserSettings.user_id),
                       (FileViewingSession, FileViewingSession.user_id)):
        assert db.exec(select(model).where(col == seed.student_a_id)).all() == [], model.__name__

    # Another user's data is untouched.
    assert db.get(User, seed.student_b_id) is not None
    assert db.get(Material, other.id) is not None

    auth0.users.delete.assert_called_once_with("auth0|student-a")
    set_cookie = r.headers.get("set-cookie", "")
    assert "auth_token=" in set_cookie and ("Max-Age=0" in set_cookie or "expires=" in set_cookie.lower())


def test_wrong_password_is_rejected_and_nothing_is_deleted(client, seed, db, as_user, auth0, password_ok):
    as_user(seed.student_a_id)
    r = _delete(client, password="Wrong#Pass1")
    assert r.status_code == 403
    db.expire_all()
    assert db.get(User, seed.student_a_id) is not None
    auth0.users.delete.assert_not_called()


def test_missing_password_is_rejected(client, seed, db, as_user, auth0, password_ok):
    as_user(seed.student_a_id)
    r = _delete(client)
    assert r.status_code == 400
    assert db.get(User, seed.student_a_id) is not None


def test_password_for_a_different_identity_is_rejected(client, seed, db, as_user, auth0, monkeypatch):
    # A valid login that resolves to some other Auth0 user must not count.
    monkeypatch.setattr(auth_module, "_auth0_id_if_password_valid", lambda e, p: "auth0|someone-else")
    as_user(seed.student_a_id)
    assert _delete(client, password="Right#Pass1").status_code == 403
    assert db.get(User, seed.student_a_id) is not None


def test_auth0_failure_after_purge_still_succeeds(client, seed, db, as_user, auth0, password_ok):
    auth0.users.delete.side_effect = RuntimeError("auth0 down")
    as_user(seed.student_a_id)
    r = _delete(client, password="Right#Pass1")
    assert r.status_code == 204
    db.expire_all()
    assert db.get(User, seed.student_a_id) is None


def test_auth0_client_unavailable_still_succeeds(client, seed, db, as_user, monkeypatch, password_ok):
    monkeypatch.setattr(auth_module, "get_auth0_admin", lambda: None)
    as_user(seed.student_a_id)
    assert _delete(client, password="Right#Pass1").status_code == 204
    db.expire_all()
    assert db.get(User, seed.student_a_id) is None


def test_social_identity_confirms_with_email(client, seed, db, as_user, auth0, password_ok):
    social = User(auth0_id="google-oauth2|123", email="social@post.jce.ac.il",
                  name="Social", role="STUDENT", major_id=seed.major_id)
    db.add(social); db.commit(); db.refresh(social)
    social_id = social.id
    as_user(social_id)

    assert _delete(client, password="anything").status_code == 400  # email required
    assert _delete(client, email="someone@else.com").status_code == 403
    assert password_ok == []  # never tried a password login for this identity

    r = _delete(client, email="  Social@POST.jce.ac.il ")
    assert r.status_code == 204
    db.expire_all()
    assert db.get(User, social_id) is None
    auth0.users.delete.assert_called_once_with("google-oauth2|123")


def test_last_admin_cannot_delete_themselves(client, seed, db, as_user, auth0, password_ok):
    as_user(seed.admin_id)
    r = _delete(client, password="Right#Pass1")
    assert r.status_code == 409
    assert "last admin" in r.json()["detail"]
    db.expire_all()
    assert db.get(User, seed.admin_id) is not None
    auth0.users.delete.assert_not_called()


def test_last_moderator_cannot_delete_themselves(client, seed, db, as_user, auth0, password_ok):
    as_user(seed.moderator_id)
    assert _delete(client, password="Right#Pass1").status_code == 409
    assert db.get(User, seed.moderator_id) is not None


def test_admin_can_delete_when_another_admin_exists(client, seed, db, as_user, auth0, password_ok):
    db.add(User(auth0_id="auth0|admin-2", email="admin2@post.jce.ac.il",
                name="Admin Two", role="ADMIN", major_id=seed.major_id))
    db.commit()
    as_user(seed.admin_id)
    assert _delete(client, password="Right#Pass1").status_code == 204
    db.expire_all()
    assert db.get(User, seed.admin_id) is None


def test_second_request_after_deletion_is_idempotent(client, seed, db, as_user, auth0, password_ok):
    """A request that authenticated before a concurrent delete committed finds
    no row once it gets the lock, and reports the same outcome."""
    as_user(seed.student_a_id)
    from utils.auth_utils import get_verified_user
    stale = db.get(User, seed.student_a_id)
    db.expunge(stale)

    assert _delete(client, password="Right#Pass1").status_code == 204
    app.dependency_overrides[get_verified_user] = lambda: stale  # already-authenticated twin
    r = _delete(client, password="Right#Pass1")
    assert r.status_code == 204
    auth0.users.delete.assert_called_once()


def test_delete_is_rate_limited(client, seed, as_user, auth0, password_ok):
    as_user(seed.student_a_id)
    codes = [_delete(client, password="Wrong#Pass1").status_code for _ in range(4)]
    assert codes[:3] == [403] * 3
    assert codes[3] == 429


# --- review follow-ups ---

def test_auth0_identity_is_deleted_before_the_purge_commits(client, seed, db, as_user, auth0, password_ok):
    """While Auth0 is being called the row must still be visible (uncommitted
    delete), so a concurrent signup can't adopt the identity being deleted."""
    import database
    from sqlmodel import Session
    seen = []

    def check(_auth0_id):
        with Session(database.engine) as other:
            seen.append(other.get(User, seed.student_a_id) is not None)

    auth0.users.delete.side_effect = check
    as_user(seed.student_a_id)
    assert _delete(client, password="Right#Pass1").status_code == 204
    assert seen == [True]
    db.expire_all()
    assert db.get(User, seed.student_a_id) is None


def test_guard_uses_the_role_read_under_the_lock(client, seed, db, auth0, password_ok):
    """Authenticated as a student, but promoted to the only moderator since."""
    from utils.auth_utils import get_verified_user
    stale = db.get(User, seed.student_a_id)
    db.expunge(stale)  # keeps role=STUDENT
    mod = db.get(User, seed.moderator_id)
    mod.role = "STUDENT"
    promoted = db.get(User, seed.student_a_id)
    promoted.role = "MODERATOR"
    db.add(mod); db.add(promoted); db.commit()

    app.dependency_overrides[get_verified_user] = lambda: stale
    assert _delete(client, password="Right#Pass1").status_code == 409
    db.expire_all()
    assert db.get(User, seed.student_a_id) is not None


def test_non_ascii_email_confirmation_is_a_clean_403(client, seed, db, as_user, auth0):
    social = User(auth0_id="google-oauth2|456", email="social2@post.jce.ac.il",
                  name="Social", role="STUDENT", major_id=seed.major_id)
    db.add(social); db.commit(); db.refresh(social)
    as_user(social.id)
    assert _delete(client, email="סטודנט@post.jce.ac.il").status_code == 403


def test_issued_before_account_cutoff():
    from datetime import datetime, timedelta, timezone
    from utils.auth_utils import issued_before_account

    created = datetime(2026, 12, 6, 12, 0, 0)  # naive UTC, as stored

    def ts(dt):
        return dt.replace(tzinfo=timezone.utc).timestamp()

    assert issued_before_account(ts(created - timedelta(hours=1)), created)
    assert not issued_before_account(ts(created + timedelta(minutes=1)), created)
    assert not issued_before_account(ts(created - timedelta(seconds=2)), created)  # clock skew
    assert not issued_before_account(None, created)


def test_pre_deletion_token_cannot_unlock_a_readopted_account(client, seed, monkeypatch):
    """Real get_verified_user: a token issued before the (re-created) user row is rejected."""
    import time
    from types import SimpleNamespace
    import utils.auth_utils as au

    claims = {}
    monkeypatch.setattr(au, "get_jwks_client", lambda: SimpleNamespace(
        get_signing_key_from_jwt=lambda t: SimpleNamespace(key="k")))
    monkeypatch.setattr(au.jwt, "decode", lambda *a, **k: dict(claims))

    claims.update(sub="auth0|student-a", iat=int(time.time()) - 3600)
    r = client.get(EXPORT, headers={"Authorization": "Bearer old-token"})
    assert r.status_code == 401
    assert r.json()["detail"] == "Token predates this account."

    claims.update(iat=int(time.time()) + 1)
    assert client.get(EXPORT, headers={"Authorization": "Bearer new-token"}).status_code == 200
