from runtime_setup import force_utf8_stdio, resolve_gcp_credentials

# Before anything logs or imports utils.shared (which builds the GCS client).
force_utf8_stdio()
resolve_gcp_credentials()

import os
import logging
from slowapi import Limiter, _rate_limit_exceeded_handler
from slowapi.errors import RateLimitExceeded
from slowapi.util import get_remote_address
from fastapi.middleware.cors import CORSMiddleware
from fastapi import FastAPI, Depends, Request
from fastapi.responses import JSONResponse
from starlette.middleware.base import BaseHTTPMiddleware
from sqlmodel import Session, select
from contextlib import asynccontextmanager
from database import get_session
from observability import UNHANDLED_LOGGER, configure_logging, init_sentry, RequestIdMiddleware
from utils.proxy_guard import ProxySecretMiddleware, warn_if_unconfigured
from routers import auth, catalog, files, admin, gamification, activity, viewer, ai, tasks, settings, pinned_courses, notifications, directory, feedback, account, unsubscribe, comments, reports, licenses

configure_logging()
init_sentry()
logger = logging.getLogger("geekshub")
unhandled_logger = logging.getLogger(UNHANDLED_LOGGER)

limiter = Limiter(key_func=get_remote_address)


# --- App Setup & Lifespan ---
@asynccontextmanager
async def lifespan(app: FastAPI):
    # Schema is managed by Alembic (`alembic upgrade head` runs in start.sh).
    logger.info("Starting up GeeksHub API")
    warn_if_unconfigured()
    # RAG embedding runs in the separate worker process (embed_worker.py), which
    # also resumes jobs a crash or redeploy interrupted.
    yield
    logger.info("Shutting down GeeksHub API")

class SecurityHeadersMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next):
        response = await call_next(request)
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
        return response

app = FastAPI(title="GeeksHub API", lifespan=lifespan)

# slowapi wiring: without the registered exception handler, a tripped
# @limiter.limit decorator surfaces as an unstyled error instead of a clean 429.
app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)



# Catch-all safety net: any exception a route forgot to handle would otherwise
# bubble up as a bare 500. We log the full traceback server-side (for us) and
# return a calm, generic message to the user — never the raw exception, SQL,
# or stack trace. Handlers registered for HTTPException / RequestValidationError
# still run first, so intentional 4xx responses keep their specific messages.
@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception):
    # For our own logs only: Sentry's FastAPI integration reports the exception
    # itself, so this logger is ignored there (see observability.init_sentry).
    unhandled_logger.error(
        "Unhandled error on %s %s", request.method, request.url.path, exc_info=exc,
    )
    return JSONResponse(
        status_code=500,
        content={
            "detail": "Something went wrong on our end. This is on us — please try again in a moment.",
        },
    )

app.add_middleware(SecurityHeadersMiddleware)
app.add_middleware(RequestIdMiddleware)

# --- CORS ---
app.add_middleware(
    CORSMiddleware,
    allow_origins=[os.getenv("FRONTEND_URL", "http://localhost:5173")],
    allow_credentials=True,   
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type", "Authorization", "Cookie"],
)

# Added last, so it runs first: rejects requests that bypassed the Vercel proxy
# (and could spoof X-Forwarded-For). No-op while PROXY_SHARED_SECRET is unset.
app.add_middleware(ProxySecretMiddleware)

# --- Include All Routers ---
app.include_router(auth.router)
app.include_router(catalog.router)
app.include_router(files.router)
app.include_router(admin.router)
app.include_router(gamification.router)
app.include_router(activity.router)
app.include_router(viewer.router)
app.include_router(ai.router)
app.include_router(tasks.router)
app.include_router(settings.router)
app.include_router(pinned_courses.router)
app.include_router(notifications.router)
app.include_router(directory.router)
app.include_router(feedback.router)
app.include_router(account.router)
app.include_router(unsubscribe.router)
app.include_router(comments.router)
app.include_router(reports.router)
app.include_router(licenses.router)

# --- Base System Routes ---
@app.get("/api/v1/health", tags=["System"])
def health_check():
    # Liveness only. Render calls this every few seconds: a query here would keep
    # Neon's compute awake around the clock and burn through its monthly quota.
    return {"status": "online"}


@app.get("/api/v1/health/db", tags=["System"])
def database_health_check(session: Session = Depends(get_session)):
    """On-demand database check (smoke tests). Don't poll it: it wakes Neon."""
    try:
        session.exec(select(1)).first()
        return {"status": "online", "database": "connected"}
    except Exception:
        return JSONResponse(status_code=503, content={"status": "degraded", "database": "disconnected"})
