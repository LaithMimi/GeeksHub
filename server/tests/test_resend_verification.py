"""A2 — POST /api/v1/resend-verification.

Auth0 is mocked at get_auth0_admin; validation, the anti-enumeration contract,
identity filtering and both rate limits (per IP, per email) run for real.
The Auth0 work is a BackgroundTask, which TestClient runs before returning.
"""
from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest

import routers.auth as auth_module

URL = "/api/v1/resend-verification"
GENERIC = {"message": auth_module.RESEND_VERIFICATION_MESSAGE}
EMAIL = "student.a@post.jce.ac.il"


@pytest.fixture(autouse=True)
def _reset_per_email_limit():
    auth_module._resend_by_email.clear()
    yield
    auth_module._resend_by_email.clear()


@pytest.fixture()
def admin(monkeypatch):
    mock = MagicMock(name="MockAuth0Admin")
    mock.users.list_users_by_email.return_value = []
    monkeypatch.setattr(auth_module, "get_auth0_admin", lambda: mock)
    return mock


def _user(user_id="auth0|abc", verified=False, blocked=False):
    return SimpleNamespace(user_id=user_id, email_verified=verified, blocked=blocked)


# --- anti-enumeration: identical 200 for every account state ---

def test_unknown_email_returns_generic_200_and_sends_nothing(client, admin):
    r = client.post(URL, json={"email": "nobody@post.jce.ac.il"})
    assert (r.status_code, r.json()) == (200, GENERIC)
    admin.jobs.verification_email.create.assert_not_called()


def test_unverified_user_gets_verification_job(client, admin):
    admin.users.list_users_by_email.return_value = [_user()]
    r = client.post(URL, json={"email": "  Student.A@POST.jce.ac.il "})
    assert (r.status_code, r.json()) == (200, GENERIC)
    # Normalised before the lookup (Auth0 stores emails lower-case).
    assert admin.users.list_users_by_email.call_args.kwargs["email"] == EMAIL
    admin.jobs.verification_email.create.assert_called_once_with(user_id="auth0|abc")


def test_verified_user_gets_no_job(client, admin):
    admin.users.list_users_by_email.return_value = [_user(verified=True)]
    r = client.post(URL, json={"email": EMAIL})
    assert (r.status_code, r.json()) == (200, GENERIC)
    admin.jobs.verification_email.create.assert_not_called()


def test_blocked_user_gets_no_job(client, admin):
    admin.users.list_users_by_email.return_value = [_user(blocked=True)]
    r = client.post(URL, json={"email": EMAIL})
    assert (r.status_code, r.json()) == (200, GENERIC)
    admin.jobs.verification_email.create.assert_not_called()


def test_only_database_identity_is_emailed_when_several_users_share_the_email(client, admin):
    admin.users.list_users_by_email.return_value = [
        _user("google-oauth2|123", verified=False),
        _user("auth0|db-user", verified=False),
    ]
    assert client.post(URL, json={"email": EMAIL}).json() == GENERIC
    admin.jobs.verification_email.create.assert_called_once_with(user_id="auth0|db-user")


def test_user_missing_from_our_db_behaves_the_same(client, admin, seed):
    # Endpoint never consults our DB: an Auth0-only user gets the same treatment.
    admin.users.list_users_by_email.return_value = [_user("auth0|not-in-db")]
    r = client.post(URL, json={"email": "auth0.only@post.jce.ac.il"})
    assert (r.status_code, r.json()) == (200, GENERIC)
    admin.jobs.verification_email.create.assert_called_once_with(user_id="auth0|not-in-db")


@pytest.mark.parametrize("where", ["lookup", "job"])
def test_auth0_errors_are_swallowed(client, admin, where):
    admin.users.list_users_by_email.return_value = [_user()]
    if where == "lookup":
        admin.users.list_users_by_email.side_effect = TimeoutError("auth0 timeout")
    else:
        admin.jobs.verification_email.create.side_effect = RuntimeError("429 Too Many Requests")
    r = client.post(URL, json={"email": EMAIL})
    assert (r.status_code, r.json()) == (200, GENERIC)


def test_missing_management_client_still_returns_generic_200(client, monkeypatch):
    monkeypatch.setattr(auth_module, "get_auth0_admin", lambda: None)
    r = client.post(URL, json={"email": EMAIL})
    assert (r.status_code, r.json()) == (200, GENERIC)


# --- validation ---

@pytest.mark.parametrize("body", [
    {"email": ""},
    {"email": "   "},
    {"email": "not-an-email"},
    {"email": "a@b"},
    {"email": "two@@post.jce.ac.il"},
    {"email": "x" * 250 + "@a.io"},
    {},
])
def test_invalid_email_is_422_not_500(client, admin, body):
    r = client.post(URL, json=body)
    assert r.status_code == 422, r.text
    admin.users.list_users_by_email.assert_not_called()


# --- rate limits ---

def test_per_ip_rate_limited_after_3_per_hour(client, admin):
    statuses = [client.post(URL, json={"email": f"s{i}@post.jce.ac.il"}).status_code for i in range(4)]
    assert statuses[:3] == [200] * 3, statuses
    assert statuses[3] == 429, f"4th request should be 429, got {statuses[3]}"


def test_per_email_limit_is_silent_and_independent_of_ip(client, admin, monkeypatch):
    monkeypatch.setattr(auth_module, "RESEND_PER_EMAIL_LIMIT", 1)
    admin.users.list_users_by_email.return_value = [_user()]

    first = client.post(URL, json={"email": EMAIL})
    auth_module.limiter.reset()  # simulate a second request from a different IP
    second = client.post(URL, json={"email": EMAIL.upper()})  # same address, different case

    # Same generic 200 (no enumeration), but only one email sent.
    assert first.json() == second.json() == GENERIC
    assert first.status_code == second.status_code == 200
    assert admin.jobs.verification_email.create.call_count == 1

    # A different address is unaffected.
    client.post(URL, json={"email": "other@post.jce.ac.il"})
    assert admin.jobs.verification_email.create.call_count == 2
