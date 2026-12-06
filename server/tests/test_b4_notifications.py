"""B4 — notify() helper, Resend email, unsubscribe links.

Resend is never called: send_email is replaced with a recorder, or httpx.post
is mocked when send_email itself is under test. TestClient runs background
tasks after the response, so queued emails are visible once a call returns.
"""
from unittest.mock import MagicMock, patch
from uuid import uuid4

import httpx
import jwt
import pytest
from sqlmodel import Session, select

import routers.admin as admin_module
import utils.email as email_module
from models import FileRequest, MaterialRequest, User, UserNotification, UserSettings
from utils.email import make_unsubscribe_token, read_unsubscribe_token, send_email
from utils.notify import KINDS, notify

SECRET = "test-email-token-secret-0123456789abcdef"


@pytest.fixture()
def email_env(monkeypatch):
    """Email fully configured; every send is recorded instead of hitting Resend."""
    monkeypatch.setenv("RESEND_API_KEY", "re_test")
    monkeypatch.setenv("EMAIL_FROM", "GeeksHub <notify@example.test>")
    monkeypatch.setenv("EMAIL_TOKEN_SECRET", SECRET)
    monkeypatch.setenv("FRONTEND_URL", "https://geekshub.example.test")
    sent = []
    monkeypatch.setattr("utils.notify.send_email",
                        lambda to, subject, html, text, unsub=None: sent.append(
                            {"to": to, "subject": subject, "html": html, "text": text, "unsub": unsub}))
    return sent


@pytest.fixture()
def no_email_env(monkeypatch):
    for k in ("RESEND_API_KEY", "EMAIL_FROM", "EMAIL_TOKEN_SECRET"):
        monkeypatch.delenv(k, raising=False)


@pytest.fixture()
def embed_stub(monkeypatch):
    monkeypatch.setattr(admin_module, "embed_single", lambda *a: None)


def _settings(db, user_id, **values):
    s = db.get(UserSettings, user_id) or UserSettings(user_id=user_id)
    for k, v in values.items():
        setattr(s, k, v)
    db.add(s); db.commit()


def _pending_request(db, seed, user_id=None, title="Midterm 2025"):
    req = FileRequest(user_id=user_id or seed.student_a_id, course_id=seed.course_id,
                      type_id=seed.type_id, lecturer_id=seed.lecturer_id, title=title,
                      academic_year=1, material_year=2025,
                      file_url="pending_uploads/upload_ab12.pdf", status="pending")
    db.add(req); db.commit(); db.refresh(req)
    return req


def _notifs(db, user_id):
    db.expire_all()
    return db.exec(select(UserNotification).where(UserNotification.user_id == user_id)).all()


class _Tasks:
    """Stands in for BackgroundTasks: records what would run."""
    def __init__(self):
        self.tasks = []

    def add_task(self, fn, *args, **kwargs):
        self.tasks.append((fn, args, kwargs))


# --- notify() itself -------------------------------------------------------

def test_every_kind_has_all_three_languages():
    for name, kind in KINDS.items():
        assert set(kind.text) == {"en", "he", "ar"}, name


def test_notify_writes_row_with_kind_and_link(seed, db, email_env):
    user = db.get(User, seed.student_a_id)
    tasks = _Tasks()
    notify(db, tasks, user, "material_approved", params={"title": "Quiz 1"}, link="/uploads")
    db.commit()

    [n] = _notifs(db, seed.student_a_id)
    assert n.kind == "material_approved"
    assert n.link == "/uploads"
    assert n.title == "Upload Approved"
    assert n.message == 'Your upload "Quiz 1" has been approved and is now live.'


def test_notify_unknown_kind_raises(seed, db):
    with pytest.raises(ValueError):
        notify(db, None, db.get(User, seed.student_a_id), "nope")


def test_missing_settings_row_uses_defaults(seed, db, email_env):
    """No settings row: notify_admin_updates defaults off, notify_new_materials on."""
    user = db.get(User, seed.student_a_id)
    assert db.get(UserSettings, user.id) is None
    tasks = _Tasks()

    notify(db, tasks, user, "material_approved", params={"title": "x"})
    assert tasks.tasks == []
    notify(db, tasks, user, "request_fulfilled", params={"course": "Intro to SE"})
    assert len(tasks.tasks) == 1


@pytest.mark.parametrize("kind,setting,params", [
    ("material_approved", "notify_admin_updates", {"title": "x"}),
    ("material_rejected", "notify_admin_updates", {"title": "x", "reason": ""}),
    ("request_fulfilled", "notify_new_materials", {"course": "c"}),
    ("general", "notify_admin_updates", {"title": "t", "body": "b"}),
])
def test_opt_out_blocks_email_but_not_the_row(seed, db, email_env, kind, setting, params):
    user = db.get(User, seed.student_a_id)
    for enabled, expected in ((True, 1), (False, 0)):
        _settings(db, user.id, **{setting: enabled})
        tasks = _Tasks()
        notify(db, tasks, user, kind, params=params)
        assert len(tasks.tasks) == expected, (kind, enabled)
    db.commit()
    assert len(_notifs(db, user.id)) == 2  # in-app row written both times


def test_broadcast_kind_is_never_emailed(seed, db, email_env):
    user = db.get(User, seed.student_a_id)
    _settings(db, user.id, notify_new_materials=True)
    tasks = _Tasks()
    notify(db, tasks, user, "material_requested", params={"type_label": None, "course": "c"})
    assert tasks.tasks == []


def test_no_email_without_configuration(seed, db, no_email_env):
    user = db.get(User, seed.student_a_id)
    _settings(db, user.id, notify_admin_updates=True)
    tasks = _Tasks()
    notify(db, tasks, user, "material_approved", params={"title": "x"})
    assert tasks.tasks == []


def test_notification_in_users_language(seed, db, email_env):
    user = db.get(User, seed.student_a_id)
    _settings(db, user.id, language="he", notify_admin_updates=True)
    tasks = _Tasks()
    notify(db, tasks, user, "material_rejected", params={"title": "מבחן", "reason": "קובץ חסר"},
           link="/uploads")
    db.commit()

    [n] = _notifs(db, user.id)
    assert n.title == "ההעלאה נדחתה"
    assert n.message == 'ההעלאה שלך "מבחן" נדחתה: קובץ חסר.'
    _fn, (to, subject, html, text, unsub), _ = tasks.tasks[0]
    assert to == "student.a@post.jce.ac.il"
    assert subject == "GeeksHub: ההעלאה נדחתה"
    assert 'dir="rtl"' in html and 'lang="he"' in html
    assert "https://geekshub.example.test/uploads" in html
    assert unsub.startswith("https://geekshub.example.test/api/v1/email/unsubscribe?token=")
    assert unsub in text


def test_any_material_label_is_localized(seed, db, email_env):
    user = db.get(User, seed.student_a_id)
    _settings(db, user.id, language="ar")
    notify(db, None, user, "material_requested", params={"type_label": None, "course": "SE"})
    db.commit()
    [n] = _notifs(db, user.id)
    assert "مواد" in n.message and "{" not in n.message


def test_email_html_escapes_user_text(seed, db, email_env):
    user = db.get(User, seed.student_a_id)
    _settings(db, user.id, notify_admin_updates=True)
    tasks = _Tasks()
    notify(db, tasks, user, "material_approved", params={"title": "<script>x</script>"})
    _fn, (_to, _s, html, _t, _u), _ = tasks.tasks[0]
    assert "<script>" not in html and "&lt;script&gt;" in html


# --- endpoints that notify -------------------------------------------------

def test_approve_emails_opted_in_uploader(client, seed, as_user, db, email_env, embed_stub):
    _settings(db, seed.student_a_id, notify_admin_updates=True)
    req = _pending_request(db, seed)
    as_user(seed.admin_id)

    assert client.post(f"/api/v1/admin/requests/{req.id}/approve").status_code == 200

    [n] = _notifs(db, seed.student_a_id)
    assert n.kind == "material_approved"
    assert n.link == f"/courses/{seed.course_id}/files/{req.id}"
    assert [m["to"] for m in email_env] == ["student.a@post.jce.ac.il"]


def test_approve_skips_email_by_default(client, seed, as_user, db, email_env, embed_stub):
    req = _pending_request(db, seed)
    as_user(seed.admin_id)
    assert client.post(f"/api/v1/admin/requests/{req.id}/approve").status_code == 200
    assert len(_notifs(db, seed.student_a_id)) == 1
    assert email_env == []


def test_failed_approve_sends_nothing(client, seed, as_user, db, email_env, embed_stub):
    """notify() runs before commit; if the commit fails the email must not go out."""
    _settings(db, seed.student_a_id, notify_admin_updates=True)
    req = _pending_request(db, seed)
    as_user(seed.admin_id)

    with patch.object(Session, "commit", side_effect=RuntimeError("db down")):
        r = client.post(f"/api/v1/admin/requests/{req.id}/approve")

    assert r.status_code == 500
    assert email_env == []
    assert _notifs(db, seed.student_a_id) == []


def test_reject_notifies_with_reason(client, seed, as_user, db, email_env):
    _settings(db, seed.student_a_id, notify_admin_updates=True)
    req = _pending_request(db, seed)
    as_user(seed.admin_id)

    r = client.post(f"/api/v1/admin/requests/{req.id}/reject", json={"note": "blurry scan"})

    assert r.status_code == 200, r.text
    [n] = _notifs(db, seed.student_a_id)
    assert n.kind == "material_rejected" and n.link == "/uploads"
    assert n.message == 'Your upload "Midterm 2025" was rejected: blurry scan.'
    assert len(email_env) == 1


def test_fulfilled_request_emails_requester(client, seed, as_user, db, email_env, embed_stub):
    db.add(MaterialRequest(course_id=seed.course_id, type_id=None,
                           requested_by=seed.student_b_id, status="open"))
    db.commit()
    req = _pending_request(db, seed)
    as_user(seed.admin_id)

    assert client.post(f"/api/v1/admin/requests/{req.id}/approve").status_code == 200

    [n] = _notifs(db, seed.student_b_id)
    assert n.kind == "request_fulfilled"
    assert [m["to"] for m in email_env] == ["student.b@post.jce.ac.il"]


def test_cohort_broadcast_is_in_app_only(client, seed, as_user, db, email_env):
    as_user(seed.student_a_id)
    r = client.post(f"/api/v1/courses/{seed.course_id}/request-files", json={"typeId": None})

    assert r.status_code == 200, r.text
    assert r.json()["notified"] >= 1
    rows = _notifs(db, seed.student_b_id)
    assert [n.kind for n in rows] == ["material_requested"]
    assert rows[0].link == f"/courses/{seed.course_id}/materials"
    assert "materials" in rows[0].message
    assert email_env == []


def test_notifications_api_returns_kind_and_link(client, seed, as_user, db):
    notify(db, None, db.get(User, seed.student_a_id), "material_rejected",
           params={"title": "x", "reason": ""}, link="/uploads")
    db.commit()
    as_user(seed.student_a_id)

    [n] = client.get("/api/v1/me/notifications").json()
    assert n["kind"] == "material_rejected"
    assert n["link"] == "/uploads"


def test_settings_api_exposes_notify_comments(client, seed, as_user):
    as_user(seed.student_a_id)
    assert client.get("/api/v1/me/settings").json()["notifyComments"] is True
    r = client.patch("/api/v1/me/settings", json={"notifyComments": False})
    assert r.status_code == 200 and r.json()["notifyComments"] is False


# --- send_email -------------------------------------------------------------

def test_send_email_without_key_does_nothing(no_email_env):
    with patch.object(email_module.httpx, "post") as post:
        assert send_email("a@b.test", "s", "<p>h</p>", "t") is False
    post.assert_not_called()


def test_send_email_key_without_secret_does_nothing(monkeypatch):
    monkeypatch.setenv("RESEND_API_KEY", "re_test")
    monkeypatch.setenv("EMAIL_FROM", "x@example.test")
    monkeypatch.delenv("EMAIL_TOKEN_SECRET", raising=False)
    with patch.object(email_module.httpx, "post") as post:
        assert send_email("a@b.test", "s", "h", "t") is False
    post.assert_not_called()


def test_send_email_posts_to_resend(monkeypatch):
    monkeypatch.setenv("RESEND_API_KEY", "re_test")
    monkeypatch.setenv("EMAIL_FROM", "GeeksHub <notify@example.test>")
    monkeypatch.setenv("EMAIL_TOKEN_SECRET", SECRET)
    with patch.object(email_module.httpx, "post", return_value=MagicMock(status_code=200)) as post:
        assert send_email("a@b.test", "Hello", "<p>h</p>", "t", unsubscribe="https://u") is True

    url = post.call_args.args[0]
    kwargs = post.call_args.kwargs
    assert url == "https://api.resend.com/emails"
    assert kwargs["headers"] == {"Authorization": "Bearer re_test"}
    assert kwargs["json"]["to"] == ["a@b.test"]
    assert kwargs["json"]["from"] == "GeeksHub <notify@example.test>"
    assert kwargs["json"]["headers"]["List-Unsubscribe"] == "<https://u>"
    assert kwargs["json"]["headers"]["List-Unsubscribe-Post"] == "List-Unsubscribe=One-Click"


@pytest.mark.parametrize("outcome", [
    MagicMock(status_code=422, text="invalid from"),
    httpx.ConnectError("down"),
])
def test_send_email_never_raises(monkeypatch, outcome):
    monkeypatch.setenv("RESEND_API_KEY", "re_test")
    monkeypatch.setenv("EMAIL_FROM", "x@example.test")
    monkeypatch.setenv("EMAIL_TOKEN_SECRET", SECRET)
    kw = {"side_effect": outcome} if isinstance(outcome, Exception) else {"return_value": outcome}
    with patch.object(email_module.httpx, "post", **kw):
        assert send_email("a@b.test", "s", "h", "t") is False


# --- unsubscribe ------------------------------------------------------------

UNSUB = "/api/v1/email/unsubscribe"


def test_token_round_trip(email_env, seed):
    token = make_unsubscribe_token(seed.student_a_id, "notify_new_materials")
    assert read_unsubscribe_token(token) == (seed.student_a_id, "notify_new_materials")


def test_token_rejects_other_settings(email_env, seed):
    with pytest.raises(ValueError):
        make_unsubscribe_token(seed.student_a_id, "compact_mode")
    forged = jwt.encode({"sub": str(seed.student_a_id), "setting": "compact_mode",
                         "purpose": "email_unsubscribe"}, SECRET, algorithm="HS256")
    assert read_unsubscribe_token(forged) is None


@pytest.mark.parametrize("token", [
    "garbage",
    jwt.encode({"sub": "x", "setting": "notify_new_materials", "purpose": "email_unsubscribe"},
               "wrong-secret-0123456789abcdef0123456789", algorithm="HS256"),
    jwt.encode({"sub": str(uuid4()), "setting": "notify_new_materials", "purpose": "login"},
               SECRET, algorithm="HS256"),
])
def test_bad_tokens_are_rejected(client, email_env, token):
    assert client.get(UNSUB, params={"token": token}).status_code == 400
    assert client.post(UNSUB, params={"token": token}).status_code == 400


def test_get_shows_page_and_changes_nothing(client, seed, db, email_env):
    _settings(db, seed.student_a_id, notify_new_materials=True, language="ar")
    token = make_unsubscribe_token(seed.student_a_id, "notify_new_materials")

    r = client.get(UNSUB, params={"token": token})

    assert r.status_code == 200
    assert 'dir="rtl"' in r.text and "<form" in r.text
    db.expire_all()
    assert db.get(UserSettings, seed.student_a_id).notify_new_materials is True


def test_post_flips_only_that_setting(client, seed, db, email_env):
    _settings(db, seed.student_a_id, notify_new_materials=True, notify_admin_updates=True)
    token = make_unsubscribe_token(seed.student_a_id, "notify_admin_updates")

    r = client.post(UNSUB, params={"token": token}, data={"List-Unsubscribe": "One-Click"})

    assert r.status_code == 200
    db.expire_all()
    s = db.get(UserSettings, seed.student_a_id)
    assert s.notify_admin_updates is False
    assert s.notify_new_materials is True


def test_post_creates_settings_row_for_user_without_one(client, seed, db, email_env):
    token = make_unsubscribe_token(seed.student_b_id, "notify_new_materials")
    assert client.post(UNSUB, params={"token": token}).status_code == 200
    db.expire_all()
    assert db.get(UserSettings, seed.student_b_id).notify_new_materials is False


def test_unsubscribe_for_deleted_user_is_rejected(client, email_env):
    token = make_unsubscribe_token(uuid4(), "notify_new_materials")
    assert client.post(UNSUB, params={"token": token}).status_code == 400
