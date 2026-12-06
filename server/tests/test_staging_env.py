"""A4: ENVIRONMENT=staging behaves like production (HTTPS cookies, JSON logs),
and extra CORS origins are opt-in via CORS_ORIGIN_REGEX."""
import json
import logging

import jwt as pyjwt
import pytest

import observability
import runtime_env
from routers import auth as auth_module

SIGNIN = "/api/v1/signin"


def _mock_gettoken(monkeypatch):
    """Patch GetToken so signin never reaches the real Auth0 tenant."""
    id_token = pyjwt.encode({"email_verified": True}, "k", algorithm="HS256")

    class FakeGetToken:
        def __init__(self, *a, **k): ...
        def login(self, **kwargs):
            return {"id_token": id_token, "access_token": "fake-access-token"}

    monkeypatch.setattr(auth_module, "GetToken", FakeGetToken)


@pytest.mark.parametrize("value,deployed", [
    ("production", True),
    ("staging", True),
    ("Staging ", True),
    ("development", False),
    ("", False),
    ("preview", False),
])
def test_is_deployed(monkeypatch, value, deployed):
    monkeypatch.setenv("ENVIRONMENT", value)
    assert runtime_env.is_deployed() is deployed


def test_is_deployed_defaults_to_development(monkeypatch):
    monkeypatch.delenv("ENVIRONMENT", raising=False)
    assert runtime_env.current_environment() == "development"
    assert runtime_env.is_deployed() is False


def test_cors_origin_regex_is_opt_in(monkeypatch):
    monkeypatch.delenv("CORS_ORIGIN_REGEX", raising=False)
    assert runtime_env.cors_origin_regex() is None
    monkeypatch.setenv("CORS_ORIGIN_REGEX", "")
    assert runtime_env.cors_origin_regex() is None
    monkeypatch.setenv("CORS_ORIGIN_REGEX", r"^https://x\.vercel\.app$")
    assert runtime_env.cors_origin_regex() == r"^https://x\.vercel\.app$"


def test_staging_cookie_flags_match_production(client, seed, monkeypatch):
    monkeypatch.setenv("ENVIRONMENT", "staging")
    _mock_gettoken(monkeypatch)
    r = client.post(SIGNIN, json={"email": "student.a@post.jce.ac.il", "password": "Valid#Pass1"})
    assert r.status_code == 200, r.text
    set_cookie = r.headers["set-cookie"].lower()
    assert "httponly" in set_cookie
    assert "secure" in set_cookie
    assert "samesite=lax" in set_cookie


def test_staging_signout_clears_cookie_with_secure_flag(client, monkeypatch):
    monkeypatch.setenv("ENVIRONMENT", "staging")
    r = client.post("/api/v1/signout")
    assert r.status_code == 200
    set_cookie = r.headers["set-cookie"].lower()
    assert "auth_token=" in set_cookie
    assert "secure" in set_cookie


def test_staging_cookie_samesite_honours_override(monkeypatch):
    monkeypatch.setenv("ENVIRONMENT", "staging")
    monkeypatch.setenv("COOKIE_SAMESITE", "none")
    assert auth_module._cookie_samesite(runtime_env.is_deployed()) == "none"


def test_development_cookie_is_not_secure(client, seed, monkeypatch):
    monkeypatch.setenv("ENVIRONMENT", "development")
    _mock_gettoken(monkeypatch)
    r = client.post(SIGNIN, json={"email": "student.a@post.jce.ac.il", "password": "Valid#Pass1"})
    assert r.status_code == 200, r.text
    assert "secure" not in r.headers["set-cookie"].lower()


@pytest.mark.parametrize("env,is_json", [("staging", True), ("production", True), ("development", False)])
def test_logging_format_per_environment(monkeypatch, env, is_json):
    root = logging.getLogger()
    saved_handlers, saved_level = root.handlers[:], root.level
    monkeypatch.setenv("ENVIRONMENT", env)
    try:
        observability.configure_logging()
        formatter = root.handlers[0].formatter
        record = logging.LogRecord("geekshub", logging.INFO, __file__, 1, "hello", None, None)
        record.request_id = "-"
        line = formatter.format(record)
        if is_json:
            assert json.loads(line)["msg"] == "hello"
        else:
            with pytest.raises(ValueError):
                json.loads(line)
    finally:
        root.handlers, root.level = saved_handlers, saved_level
