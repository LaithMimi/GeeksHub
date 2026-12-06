"""Which environment the API runs in (A4: staging).

ENVIRONMENT is one of:
  - "production": the Render service behind geekshub.questagency.ai
  - "staging":    the Render service behind Vercel Preview deployments
  - anything else (default "development"): local / CI

Production and staging are both "deployed": served over HTTPS behind Render's
proxy, so they share secure cookies, JSON logs and the embedding-job resume.
They differ only in the values of their env vars (database, bucket, keys).
"""
import os

DEPLOYED_ENVIRONMENTS = ("production", "staging")


def current_environment() -> str:
    return os.getenv("ENVIRONMENT", "development").strip().lower()


def is_deployed() -> bool:
    """True on Render (production or staging); False locally and in CI."""
    return current_environment() in DEPLOYED_ENVIRONMENTS


def cors_origin_regex() -> str | None:
    """Optional regex of extra allowed CORS origins (e.g. Vercel preview URLs).

    Unset by default, so only FRONTEND_URL is allowed. The SPA normally calls
    the API through Vercel's same-origin /api/v1 rewrite, where CORS does not
    apply; this is only for clients that call the Render URL directly.
    """
    return os.getenv("CORS_ORIGIN_REGEX") or None
