"""Transactional email through Resend, plus signed unsubscribe tokens.

send_email() never raises: email is a side channel, and a Resend outage must
not fail the request that triggered it. With RESEND_API_KEY unset (local, CI)
it logs and does nothing.

Environment:
  RESEND_API_KEY       Resend API key. Unset = email disabled.
  EMAIL_FROM           Sender, e.g. "GeeksHub <notify@notify.questagency.ai>".
  EMAIL_TOKEN_SECRET   Signs unsubscribe links. Required to send: an email
                       without a working unsubscribe link is never sent.
  FRONTEND_URL         Public origin; links in emails are built on it (the
                       frontend proxies /api/v1 to the backend).
"""
import logging
import os
from uuid import UUID

import httpx
import jwt

logger = logging.getLogger(__name__)

RESEND_URL = "https://api.resend.com/emails"
_TOKEN_PURPOSE = "email_unsubscribe"
_TOKEN_ALG = "HS256"

# The settings an unsubscribe link may switch off. Anything else in a token is rejected.
UNSUBSCRIBABLE_SETTINGS = frozenset({"notify_new_materials", "notify_admin_updates", "notify_comments"})


def frontend_url() -> str:
    return os.getenv("FRONTEND_URL", "http://localhost:5173").rstrip("/")


def email_enabled() -> bool:
    """True only when every variable needed to send a compliant email is set."""
    missing = [k for k in ("RESEND_API_KEY", "EMAIL_FROM", "EMAIL_TOKEN_SECRET") if not os.getenv(k)]
    if missing and os.getenv("RESEND_API_KEY"):
        # A key without the rest is a misconfiguration worth shouting about.
        logger.error("email: RESEND_API_KEY is set but %s missing; not sending", ", ".join(missing))
    return not missing


def make_unsubscribe_token(user_id: UUID, setting: str) -> str:
    if setting not in UNSUBSCRIBABLE_SETTINGS:
        raise ValueError(f"not an unsubscribable setting: {setting}")
    # No expiry on purpose: an unsubscribe link in an old email must keep working.
    return jwt.encode(
        {"sub": str(user_id), "setting": setting, "purpose": _TOKEN_PURPOSE},
        os.environ["EMAIL_TOKEN_SECRET"],
        algorithm=_TOKEN_ALG,
    )


def read_unsubscribe_token(token: str) -> tuple[UUID, str] | None:
    """Returns (user_id, setting), or None for any invalid, forged or foreign token."""
    secret = os.getenv("EMAIL_TOKEN_SECRET")
    if not secret:
        return None
    try:
        claims = jwt.decode(token, secret, algorithms=[_TOKEN_ALG])
        if claims.get("purpose") != _TOKEN_PURPOSE:
            return None
        setting = claims.get("setting")
        if setting not in UNSUBSCRIBABLE_SETTINGS:
            return None
        return UUID(claims["sub"]), setting
    except (jwt.PyJWTError, KeyError, ValueError, TypeError):
        return None


def unsubscribe_url(token: str) -> str:
    return f"{frontend_url()}/api/v1/email/unsubscribe?token={token}"


def send_email(to: str, subject: str, html: str, text: str, unsubscribe: str | None = None) -> bool:
    """Sends one email. Returns True if Resend accepted it; never raises."""
    if not email_enabled():
        logger.info("email: disabled, not sending %r", subject)
        return False

    payload: dict = {
        "from": os.environ["EMAIL_FROM"],
        "to": [to],
        "subject": subject,
        "html": html,
        "text": text,
    }
    if unsubscribe:
        # RFC 8058 one-click unsubscribe: mail clients POST to this URL.
        payload["headers"] = {
            "List-Unsubscribe": f"<{unsubscribe}>",
            "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
        }

    try:
        r = httpx.post(
            RESEND_URL,
            json=payload,
            headers={"Authorization": f"Bearer {os.environ['RESEND_API_KEY']}"},
            timeout=10,
        )
    except httpx.HTTPError:
        logger.exception("email: request to Resend failed for %r", subject)
        return False
    if r.status_code >= 300:
        # Resend's error body names the problem (bad sender domain, etc.); no PII in it.
        logger.error("email: Resend returned %s for %r: %s", r.status_code, subject, r.text[:500])
        return False
    return True
