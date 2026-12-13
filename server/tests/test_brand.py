"""White-label settings (server/utils/brand.py) and the sign-up domain gate."""
import pytest
from uuid import uuid4

from utils.brand import allowed_email_domains, brand_name, is_allowed_email
from utils.notify import build_email


def test_defaults_when_unset(monkeypatch):
    for key in ("BRAND_NAME", "BRAND_INSTITUTION", "ALLOWED_EMAIL_DOMAINS"):
        monkeypatch.delenv(key, raising=False)
    assert brand_name() == "GeeksHub"
    assert allowed_email_domains() == ["@post.jce.ac.il"]


@pytest.mark.parametrize("raw, expected", [
    ("foo.edu", ["@foo.edu"]),
    ("@Foo.EDU, bar.ac.il ,", ["@foo.edu", "@bar.ac.il"]),
    ("  ", ["@post.jce.ac.il"]),   # blank -> default
    (",@,", ["@post.jce.ac.il"]),  # only empty entries -> default
])
def test_allowed_email_domains_parsing(monkeypatch, raw, expected):
    monkeypatch.setenv("ALLOWED_EMAIL_DOMAINS", raw)
    assert allowed_email_domains() == expected


def test_domain_match_needs_the_at_sign(monkeypatch):
    monkeypatch.setenv("ALLOWED_EMAIL_DOMAINS", "foo.edu")
    assert is_allowed_email(" Student@FOO.edu ")
    assert not is_allowed_email("student@evilfoo.edu")
    assert not is_allowed_email("student@post.jce.ac.il")


def test_email_uses_brand_name(monkeypatch):
    monkeypatch.setenv("BRAND_NAME", "Foo")
    monkeypatch.setenv("EMAIL_TOKEN_SECRET", "test-secret")
    subject, html, text, _ = build_email(uuid4(), "notify_comments", "en", "Hi", "Body", "/x")
    assert subject == "Foo: Hi"
    assert "Open in Foo" in html and "Open in Foo" in text
    assert "GeeksHub" not in html + text

