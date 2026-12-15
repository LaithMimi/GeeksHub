"""Only accept API traffic that came through the Vercel proxy.

Rate limits key on the client IP, which uvicorn takes from the leftmost
X-Forwarded-For entry (start.sh trusts every proxy). That entry is honest only
on the Vercel path: Vercel overwrites X-Forwarded-For with the real client IP.
A request sent straight to the Render URL can put any IP there and get a fresh
rate-limit bucket on every call (signin brute force, signup spam, ...).

So vercel.ts adds a secret header to every /api/v1 request it proxies, and this
middleware rejects requests without it. Set the same value as PROXY_SHARED_SECRET
in Vercel (Production / Preview) and on the matching Render service. Unset on
the backend = not enforced (local dev, tests, docker-compose).

Rollout: set it in Vercel first and redeploy (the header is then sent and still
ignored), then set it on Render. The reverse order locks every user out until
Vercel catches up.
"""
import hmac
import logging
import os

logger = logging.getLogger("geekshub.proxy_guard")

PROXY_SECRET_HEADER = "x-geekshub-proxy-secret"

# Render's health check calls the service directly, without the header.
EXEMPT_PATHS = frozenset({"/api/v1/health"})


def proxy_secret() -> str:
    return (os.getenv("PROXY_SHARED_SECRET") or "").strip()


def warn_if_unconfigured() -> None:
    """Log once at startup when production runs without the guard."""
    if os.getenv("ENVIRONMENT", "development") == "production" and not proxy_secret():
        logger.warning(
            "PROXY_SHARED_SECRET is not set: the API accepts requests that bypass the "
            "Vercel proxy, so per-IP rate limits can be evaded with a forged X-Forwarded-For."
        )


class ProxySecretMiddleware:
    """Pure ASGI middleware: 403 for HTTP requests that lack the proxy secret."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        secret = proxy_secret()
        if scope["type"] != "http" or not secret or scope.get("path") in EXEMPT_PATHS:
            await self.app(scope, receive, send)
            return

        sent = b""
        for key, value in scope.get("headers") or []:
            if key == PROXY_SECRET_HEADER.encode("latin-1"):
                sent = value
                break

        if hmac.compare_digest(sent, secret.encode("utf-8")):
            await self.app(scope, receive, send)
            return

        body = b'{"detail":"Forbidden."}'
        await send({
            "type": "http.response.start",
            "status": 403,
            "headers": [
                (b"content-type", b"application/json"),
                (b"content-length", str(len(body)).encode("latin-1")),
            ],
        })
        await send({"type": "http.response.body", "body": body})
