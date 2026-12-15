"""White-label settings for the API, read from the environment.

Mirrors the frontend's VITE_BRAND_* variables (see README, "White-labelling"):

  BRAND_NAME             Product name in emails, the unsubscribe page and the
                         AI tutor's prompt. Default "GeeksHub".
  BRAND_INSTITUTION      Institution named in the AI tutor's prompt.
                         Default "Azrieli College of Engineering".
  ALLOWED_EMAIL_DOMAINS  Comma-separated sign-up domains, with or without "@".
                         Default "post.jce.ac.il". Keep it in step with the
                         frontend's VITE_BRAND_EMAIL_DOMAIN.

Read on each call rather than at import, so tests and a restarted process see
the current environment.
"""
import os

DEFAULT_BRAND_NAME = "GeeksHub"
DEFAULT_INSTITUTION = "Azrieli College of Engineering"
DEFAULT_EMAIL_DOMAINS = "post.jce.ac.il"


def _env(key: str, default: str) -> str:
    return (os.getenv(key) or "").strip() or default


def brand_name() -> str:
    return _env("BRAND_NAME", DEFAULT_BRAND_NAME)


def brand_institution() -> str:
    return _env("BRAND_INSTITUTION", DEFAULT_INSTITUTION)


def allowed_email_domains() -> list[str]:
    """Lower-case domains, each with a leading "@" so "evil-post.jce.ac.il"
    cannot match "post.jce.ac.il". Blank entries are ignored; an empty list
    falls back to the default."""
    raw = _env("ALLOWED_EMAIL_DOMAINS", DEFAULT_EMAIL_DOMAINS)
    domains = ["@" + d.strip().lstrip("@").lower() for d in raw.split(",") if d.strip().lstrip("@")]
    return domains or ["@" + DEFAULT_EMAIL_DOMAINS]


def is_allowed_email(email: str) -> bool:
    clean = email.lower().strip()
    return any(clean.endswith(domain) for domain in allowed_email_domains())
