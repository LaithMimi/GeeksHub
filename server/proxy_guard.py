"""Reject requests that did not come through the Vercel proxy.

Why: start.sh runs uvicorn with --forwarded-allow-ips='*', and rate limits key
on the leftmost X-Forwarded-For entry. Vercel overwrites that header with the
real client IP, but a caller hitting the Render URL directly can put any value
there and get a fresh rate-limit bucket on every request. Requiring a secret
that only Vercel's rewrite adds closes that path, so every request that reaches
a route carries a trustworthy client IP.

Config: PROXY_SHARED_SECRET (same value in Vercel and Render).
- Unset  -> guard is off (local dev, tests, and the rollout window before the
            secret is configured on both sides). Logged once at startup in
            production so it can't be forgotten silently.
- Set    -> every request except the health check must send
            X-Proxy-Secret: <value>, or it gets a 403.
"""
import hmac
import logging
import os

from fastapi import Request
from fastapi.responses import JSONResponse
from starlette.middleware.base import BaseHTTPMiddleware

logger = logging.getLogger("geekshub.proxy_guard")

PROXY_SECRET_HEADER = "X-Proxy-Secret"
SECRET_ENV = "PROXY_SHARED_SECRET"

# Render's health checker calls the service directly, without the header.
EXEMPT_PATHS = frozenset({"/api/v1/health"})


def _configured_secret() -> str:
    return os.getenv(SECRET_ENV, "").strip()


def is_request_allowed(path: str, presented: str | None, secret: str) -> bool:
    """Pure decision function so the rules are testable without a server."""
    if not secret:
        return True
    if path in EXEMPT_PATHS:
        return True
    if not presented:
        return False
    # Constant-time compare: don't leak the secret through response timing.
    return hmac.compare_digest(presented.encode("utf-8"), secret.encode("utf-8"))


def warn_if_unconfigured() -> None:
    if os.getenv("ENVIRONMENT", "development") == "production" and not _configured_secret():
        logger.warning(
            "%s is not set: the API accepts requests that bypass the Vercel proxy, "
            "so per-IP rate limits can be evaded with a forged X-Forwarded-For.",
            SECRET_ENV,
        )


class ProxySecretMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next):
        # Read per request so rotating the secret needs only a restart, and tests can toggle it.
        secret = _configured_secret()
        presented = request.headers.get(PROXY_SECRET_HEADER)
        if not is_request_allowed(request.url.path, presented, secret):
            return JSONResponse(status_code=403, content={"detail": "Forbidden."})
        return await call_next(request)
