"""
Account self-service (roadmap A3): export my data, delete my account.

  GET    /api/v1/me/export  -> JSON download of every row tied to the caller
  DELETE /api/v1/me         -> re-confirm, purge, delete the Auth0 identity

Deletion reuses directory._purge_user_data, the same purge the moderator
"delete user" action runs, so both paths remove exactly the same rows.
"""

import hmac
import json
import logging
import os
from datetime import datetime, timezone

import jwt
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from slowapi.util import get_remote_address
from sqlalchemy.exc import IntegrityError
from sqlmodel import Session, select

import routers.auth as auth_module
from database import get_session
from models import (
    User,
    Material,
    MaterialReport,
    FileRequest,
    MaterialRequest,
    PointsTransaction,
    UserRecentFile,
    UserPlatformSession,
    UserCourseActivity,
    FileViewingSession,
    UserNote,
    MaterialComment,
    AuditLog,
    UserNotification,
    PinnedCourse,
    UserSettings,
    UserTask,
    FeedbackSubmission,
)
from routers.auth import limiter, _cookie_samesite
from routers.directory import _purge_user_data
from schemas import AccountDeleteConfirm
from utils.auth_utils import get_verified_user, revoke_token
from utils.shared import get_bucket

logger = logging.getLogger("geekshub.account")
# Separate logger name so the audit trail can be filtered/routed on its own.
audit_logger = logging.getLogger("geekshub.audit")

router = APIRouter(tags=["Account"])

# Only identities on the database connection have a password we can re-check
# (signin uses the Username-Password-Authentication realm). Anything else
# (e.g. a future google-oauth2|… user) confirms by typing their email.
PASSWORD_IDENTITY_PREFIX = "auth0|"

# Staff roles that must never drop to zero holders through self-deletion.
GUARDED_ROLES = ("ADMIN", "MODERATOR")


def _token_from(request: Request) -> str | None:
    token = request.cookies.get("auth_token")
    if not token:
        header = request.headers.get("Authorization", "")
        if header.startswith("Bearer "):
            token = header.split(" ", 1)[1]
    return token


def _user_or_ip(request: Request) -> str:
    """Rate-limit bucket: the token's subject when present, else the client IP.

    The token is decoded WITHOUT verification purely to pick a bucket; the
    route itself still authenticates via get_verified_user. A forged `sub`
    only lands the forger in a different bucket and then fails auth.
    """
    token = _token_from(request)
    if token:
        try:
            sub = jwt.decode(token, options={"verify_signature": False}).get("sub")
            if sub:
                return f"user:{sub}"
        except Exception:
            pass
    return get_remote_address(request)


def requires_password(user: User) -> bool:
    return (user.auth0_id or "").startswith(PASSWORD_IDENTITY_PREFIX)


# ---------------------------------------------------------------------------
# Export
# ---------------------------------------------------------------------------

# Columns that are internal bookkeeping rather than the user's data.
_EXPORT_EXCLUDE = {
    Material: {"embedding_status", "embedding_attempts", "embedding_error", "embedding_updated_at"},
    FileRequest: {"admin_note"},  # private moderator notes, never shown to the uploader
}


def _rows(session: Session, model, column, user_id) -> list[dict]:
    exclude = _EXPORT_EXCLUDE.get(model, set())
    rows = session.exec(select(model).where(column == user_id)).all()
    return [row.model_dump(mode="json", exclude=exclude) for row in rows]


def build_export(session: Session, user: User) -> dict:
    uid = user.id
    return {
        "exportedAt": datetime.now(timezone.utc).isoformat(),
        "format": "geekshub-export/v1",
        "profile": user.model_dump(mode="json"),
        "settings": _rows(session, UserSettings, UserSettings.user_id, uid),
        "uploads": _rows(session, Material, Material.uploader_id, uid),
        "fileRequests": _rows(session, FileRequest, FileRequest.user_id, uid),
        "materialRequests": _rows(session, MaterialRequest, MaterialRequest.requested_by, uid),
        "notes": _rows(session, UserNote, UserNote.user_id, uid),
        "comments": _rows(session, MaterialComment, MaterialComment.user_id, uid),
        "tasks": _rows(session, UserTask, UserTask.user_id, uid),
        "pointsTransactions": _rows(session, PointsTransaction, PointsTransaction.user_id, uid),
        "notifications": _rows(session, UserNotification, UserNotification.user_id, uid),
        "pinnedCourses": _rows(session, PinnedCourse, PinnedCourse.user_id, uid),
        "recentFiles": _rows(session, UserRecentFile, UserRecentFile.user_id, uid),
        "courseActivity": _rows(session, UserCourseActivity, UserCourseActivity.user_id, uid),
        "platformSessions": _rows(session, UserPlatformSession, UserPlatformSession.user_id, uid),
        "viewingSessions": _rows(session, FileViewingSession, FileViewingSession.user_id, uid),
        "feedback": _rows(session, FeedbackSubmission, FeedbackSubmission.user_id, uid),
        "reports": _rows(session, MaterialReport, MaterialReport.reporter_id, uid),
        "auditLogEntries": _rows(session, AuditLog, AuditLog.actor_id, uid),
    }


@router.get("/api/v1/me/export")
@limiter.limit("5/hour", key_func=_user_or_ip)
def export_my_data(
    request: Request,
    session: Session = Depends(get_session),
    user: User = Depends(get_verified_user),
):
    data = build_export(session, user)
    filename = f"geekshub-export-{datetime.now(timezone.utc).date().isoformat()}.json"
    return Response(
        content=json.dumps(data, ensure_ascii=False, indent=2),
        media_type="application/json",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "Cache-Control": "no-store",
        },
    )


# ---------------------------------------------------------------------------
# Delete
# ---------------------------------------------------------------------------

def _confirm_identity(user: User, payload: AccountDeleteConfirm) -> None:
    """Raise 403 unless the caller re-proved control of the account."""
    if requires_password(user):
        if not payload.password:
            raise HTTPException(status_code=400, detail="Enter your password to confirm.")
        sub = auth_module._auth0_id_if_password_valid(user.email, payload.password)
        # The password must log in to THIS identity, not merely to some account.
        if not sub or sub != user.auth0_id:
            raise HTTPException(status_code=403, detail="Incorrect password.")
        return

    typed = (payload.email or "").strip().lower()
    if not typed:
        raise HTTPException(status_code=400, detail="Type your email address to confirm.")
    # Bytes: compare_digest rejects non-ASCII str.
    if not hmac.compare_digest(typed.encode("utf-8"), user.email.strip().lower().encode("utf-8")):
        raise HTTPException(status_code=403, detail="The email address doesn't match your account.")


def _delete_blobs(blob_paths: set[str]) -> None:
    """Best-effort GCS cleanup after commit (mirrors directory.delete_user)."""
    if not blob_paths:
        return
    try:
        bucket = get_bucket()
        for path in blob_paths:
            if not path:
                continue
            try:
                bucket.blob(path).delete()
            except Exception as e:
                logger.exception(f"GCS Delete failed for {path}: {e}")
    except Exception as e:
        logger.exception(f"GCS cleanup skipped: {e}")


def _delete_auth0_identity(auth0_id: str) -> bool:
    """Delete the Auth0 user. Failures are logged, never raised: the DB purge is
    flushed and gets committed regardless, so the account is gone from GeeksHub
    either way and the user must not be left stuck on an error. A leftover Auth0 identity can't sign
    in (signin requires a DB row) and is adopted again only through signup with
    the same password; ops can remove it from the Auth0 dashboard using the
    user id in the log line."""
    admin = auth_module.get_auth0_admin()
    if admin is None:
        logger.error("self-delete: Auth0 management client unavailable; identity %s not deleted", auth0_id)
        return False
    try:
        admin.users.delete(auth0_id)
        return True
    except Exception as e:
        logger.error("self-delete: Auth0 delete failed for %s: %s: %s", auth0_id, type(e).__name__, e)
        return False


def _clear_auth_cookie(response: Response) -> None:
    # Same attributes as sign_out, or browsers ignore the deletion.
    is_production = os.getenv("ENVIRONMENT", "development") == "production"
    response.delete_cookie(
        "auth_token",
        httponly=True,
        secure=is_production,
        samesite=_cookie_samesite(is_production),
    )


def _revoke_current_token(session: Session, request: Request) -> None:
    token = _token_from(request)
    if not token:
        return
    try:
        exp = jwt.decode(token, options={"verify_signature": False}).get("exp")
        expires_at = datetime.fromtimestamp(exp, tz=timezone.utc) if exp else datetime.now(timezone.utc)
        revoke_token(session, token, expires_at)
    except Exception:
        session.rollback()  # best-effort, like sign_out


@router.delete("/api/v1/me", status_code=204)
@limiter.limit("3/hour", key_func=_user_or_ip)
def delete_my_account(
    request: Request,
    payload: AccountDeleteConfirm,
    session: Session = Depends(get_session),
    current: User = Depends(get_verified_user),
):
    _confirm_identity(current, payload)

    # Serialise concurrent requests with ONE ordered locking statement: the
    # caller's row plus every holder of a guarded role, by id. A fixed order means
    # two staff deleting at once can't deadlock or both pass the "someone else is
    # left" check, and populate_existing re-reads the caller's role under the lock
    # (it may have changed since get_verified_user loaded it).
    locked = session.exec(
        select(User)
        .where((User.id == current.id) | (User.role.in_(GUARDED_ROLES)))
        .order_by(User.id)
        .with_for_update()
        .execution_options(populate_existing=True)
    ).all()
    user = next((u for u in locked if u.id == current.id), None)

    response = Response(status_code=204)
    if user is None:
        # A concurrent request already deleted this account: same outcome.
        _clear_auth_cookie(response)
        return response

    if user.role in GUARDED_ROLES and sum(1 for u in locked if u.role == user.role) <= 1:
        raise HTTPException(
            status_code=409,
            detail=f"You are the last {user.role.lower()}. Promote someone else to "
                   f"{user.role.lower()} before deleting your account.",
        )

    user_id, auth0_id = str(user.id), user.auth0_id
    try:
        blob_paths = _purge_user_data(session, user)
        session.delete(user)
        session.flush()  # surface FK problems before touching Auth0
    except IntegrityError:
        session.rollback()
        logger.exception("self-delete: purge failed for user %s", user_id)
        # 500, not the admin path's 409: 409 here means the last-staff guard.
        raise HTTPException(
            status_code=500,
            detail="Your account has data that could not be removed automatically. Please contact support.",
        )

    # Delete the Auth0 identity while the (still-locked, uncommitted) row is
    # visible: until we commit, signup sees the email as taken and can't adopt
    # the identity we're about to delete. A failure is logged, not raised.
    auth0_deleted = _delete_auth0_identity(auth0_id)
    session.commit()

    _delete_blobs(blob_paths)
    _revoke_current_token(session, request)

    # Audit trail without PII: ids only. Not an AuditLog row: that table records
    # staff actions on others, by name, and this is the user erasing themselves.
    audit_logger.info(
        "account_self_deleted user_id=%s auth0_deleted=%s uploads_removed=%d",
        user_id, auth0_deleted, len(blob_paths),
    )

    _clear_auth_cookie(response)
    return response
