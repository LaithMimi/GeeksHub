"""Proxy-secret guard (server/proxy_guard.py): requests that skip the Vercel
proxy must be refused once PROXY_SHARED_SECRET is configured."""
import pytest

from proxy_guard import EXEMPT_PATHS, PROXY_SECRET_HEADER, SECRET_ENV, is_request_allowed

SECRET = "s3cret-value"
PROTECTED = "/api/v1/years"


# --- Pure decision function -------------------------------------------------

@pytest.mark.parametrize("presented", [None, "", "wrong", SECRET])
def test_unset_secret_allows_everything(presented):
    assert is_request_allowed(PROTECTED, presented, secret="")


def test_matching_secret_is_allowed():
    assert is_request_allowed(PROTECTED, SECRET, SECRET)


@pytest.mark.parametrize("presented", [None, "", "wrong", SECRET + "x", SECRET[:-1], SECRET.upper()])
def test_missing_or_wrong_secret_is_refused(presented):
    assert not is_request_allowed(PROTECTED, presented, SECRET)


def test_health_check_is_exempt():
    assert "/api/v1/health" in EXEMPT_PATHS
    assert is_request_allowed("/api/v1/health", None, SECRET)


def test_exemption_is_exact_path_only():
    assert not is_request_allowed("/api/v1/health/extra", None, SECRET)
    assert not is_request_allowed("/api/v1/healthz", None, SECRET)


def test_non_ascii_header_value_is_refused_not_crashing():
    assert not is_request_allowed(PROTECTED, "סוד", SECRET)


# --- Through the app ---------------------------------------------------------

def test_guard_off_when_env_unset(client, monkeypatch):
    monkeypatch.delenv(SECRET_ENV, raising=False)
    assert client.get(PROTECTED).status_code != 403


def test_request_without_header_is_403(client, monkeypatch):
    monkeypatch.setenv(SECRET_ENV, SECRET)
    resp = client.get(PROTECTED)
    assert resp.status_code == 403
    assert resp.json() == {"detail": "Forbidden."}


def test_request_with_wrong_header_is_403(client, monkeypatch):
    monkeypatch.setenv(SECRET_ENV, SECRET)
    assert client.get(PROTECTED, headers={PROXY_SECRET_HEADER: "nope"}).status_code == 403


def test_request_with_correct_header_passes(client, monkeypatch):
    monkeypatch.setenv(SECRET_ENV, SECRET)
    assert client.get(PROTECTED, headers={PROXY_SECRET_HEADER: SECRET}).status_code != 403


def test_header_name_is_case_insensitive(client, monkeypatch):
    monkeypatch.setenv(SECRET_ENV, SECRET)
    assert client.get(PROTECTED, headers={"x-proxy-secret": SECRET}).status_code != 403


def test_health_reachable_without_header(client, monkeypatch):
    monkeypatch.setenv(SECRET_ENV, SECRET)
    assert client.get("/api/v1/health").status_code in (200, 503)


def test_refused_signin_never_reaches_route(client, monkeypatch):
    """A direct hit on a rate-limited route is refused before the limiter or Auth0."""
    monkeypatch.setenv(SECRET_ENV, SECRET)
    resp = client.post("/api/v1/signin", json={"email": "a@post.jce.ac.il", "password": "x"})
    assert resp.status_code == 403


def test_refused_response_keeps_security_headers(client, monkeypatch):
    monkeypatch.setenv(SECRET_ENV, SECRET)
    resp = client.get(PROTECTED)
    assert resp.headers.get("X-Content-Type-Options") == "nosniff"
    assert resp.headers.get("X-Frame-Options") == "DENY"
