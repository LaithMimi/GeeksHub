import os
import jwt
import requests
import time
import threading
from collections import deque
from fastapi import APIRouter, BackgroundTasks, HTTPException, Depends, Response, Request
from slowapi import Limiter
from slowapi.util import get_remote_address
from sqlmodel import Session, select
from auth0.authentication import GetToken
from auth0.management import Auth0
from datetime import datetime, timezone
from database import get_session
from models import User
from schemas import MeResponse, UserSignUp, UserSignIn, ForgotPassword, ResendVerification
from utils.auth_utils import get_verified_user, revoke_token
from utils.ai_access import ai_entitlement, messages_used
import logging
logger = logging.getLogger("geekshub.auth")

limiter = Limiter(key_func=get_remote_address)

# This is the magic object that replaces "app" in this file
router = APIRouter(tags=["Authentication"])

# --- Cached Auth0 Management Client ---
_auth0_admin = None
_auth0_admin_expiry = 0

def get_auth0_admin():
    global _auth0_admin, _auth0_admin_expiry
    
    # Return the cached client if its token hasn't expired yet
    if _auth0_admin and time.time() < _auth0_admin_expiry:
        return _auth0_admin
    
    try:
        domain = os.getenv("AUTH0_DOMAIN")
        get_token = GetToken(
            domain, 
            os.getenv("AUTH0_M2M_ID"), 
            client_secret=os.getenv("AUTH0_M2M_SECRET")
        )
        token_data = get_token.client_credentials(f'https://{domain}/api/v2/')
        
        _auth0_admin = Auth0(
            tenant_domain=domain, 
            token=token_data['access_token']
        )
        # Cache for 50 minutes (M2M tokens last 24h, refresh well before expiry)
        _auth0_admin_expiry = time.time() + 3000
        return _auth0_admin
        
    except Exception as e:
        logger.exception(f"Auth0 Admin Error: {e}")
        return None

@router.post("/api/v1/signup")
@limiter.limit("5/minute")  # Rate limit to prevent automated account-creation spam
def sign_up(request: Request, payload: UserSignUp, session: Session = Depends(get_session)):
    clean_email = payload.email.lower().strip()
    
    # --- DOMAIN CHECK ---
    ALLOWED_DOMAINS = ["@post.jce.ac.il"]
    if not any(clean_email.endswith(domain) for domain in ALLOWED_DOMAINS):
        raise HTTPException(
            status_code=400, 
            detail=f"Registration is currently restricted to Azrieli College students ({ALLOWED_DOMAINS})."
        )

    # 1. Check Neon DB first
    existing_user = session.exec(select(User).where(User.email == clean_email)).first()
    if existing_user:
        raise HTTPException(status_code=400, detail="An account with this email already exists.")

    admin = get_auth0_admin()
    if not admin:
        raise HTTPException(status_code=500, detail="Identity provider unavailable.")
    
    auth0_id = None # Track this for the rollback
    
    try:
        # 2. Create user in Auth0 -- or adopt an existing Auth0 account. The DB can
        # be empty while Auth0 still has the identity (e.g. a fresh production DB),
        # so a 409 is not fatal: if the submitted password logs in, the person owns
        # that Auth0 account and we just create the missing DB row for it.
        try:
            auth0_user = admin.users.create(
                email=clean_email,
                password=payload.password,
                name=payload.username,
                connection="Username-Password-Authentication"
            )
            auth0_id = auth0_user.user_id
        except Exception as create_err:
            if getattr(create_err, "status_code", None) != 409:
                raise
            existing_id = _auth0_id_if_password_valid(clean_email, payload.password)
            if not existing_id:
                raise HTTPException(
                    status_code=400,
                    detail="An account with this email already exists. Use the same password you registered with, or reset it via 'Forgot password'.",
                )
            logger.info("Signup adopted existing Auth0 account %s", existing_id)
            new_user = User(auth0_id=existing_id, email=clean_email, name=payload.username,
                            role="STUDENT", major_id=payload.major_id)
            session.add(new_user)
            session.commit()
            session.refresh(new_user)
            return new_user
        
        # 3. Save to Neon DB
        new_user = User(
            auth0_id=auth0_id,
            email=clean_email,
            name=payload.username,
            role="STUDENT",
            major_id=payload.major_id # Saving the chosen major UUID into the database
        )
        session.add(new_user)
        session.commit()
        session.refresh(new_user)
        return new_user

    except HTTPException:
        raise
    except Exception as e:
        # ROLLBACK: If we created the Auth0 user but the DB failed, delete the Auth0 user
        if auth0_id:
            logger.warning(f"Rolling back: Deleting Auth0 user {auth0_id} due to DB error.")
            admin.users.delete(auth0_id)
            
        logger.exception(f"Registration error: {e}")  # Keep for server logs
        raise HTTPException(status_code=400, detail="Registration failed. Please try again later.")

def _auth0_id_if_password_valid(email: str, password: str):
    """Return the Auth0 user id if email/password log in to Auth0, else None."""
    try:
        get_token = GetToken(os.getenv("AUTH0_DOMAIN"), os.getenv("AUTH0_M2M_ID"),
                             client_secret=os.getenv("AUTH0_M2M_SECRET"))
        resp = get_token.login(
            username=email, password=password, scope="openid",
            audience=os.getenv("AUTH0_AUDIENCE"), realm="Username-Password-Authentication",
        )
        token = resp.get("id_token") or resp.get("access_token")
        return jwt.decode(token, options={"verify_signature": False}).get("sub")
    except Exception:
        return None


@router.post("/api/v1/signin")
@limiter.limit("10/minute")  # Rate limit to prevent brute-force attacks
def sign_in(request: Request, payload: UserSignIn, response: Response, session: Session = Depends(get_session)):
    clean_email = payload.email.lower().strip()
    user = session.exec(select(User).where(User.email == clean_email)).first()
    if not user:
        # Same message as a wrong password — a distinct "no account" reply would let
        # attackers enumerate registered emails (mirrors forgot-password's design).
        raise HTTPException(status_code=401, detail="Invalid email or password.")

    domain = os.getenv("AUTH0_DOMAIN")
    try:
        get_token = GetToken(domain, os.getenv("AUTH0_M2M_ID"), client_secret=os.getenv("AUTH0_M2M_SECRET"))
        auth0_response = get_token.login(
            username=clean_email,
            password=payload.password,
            scope="openid profile email",
            audience=os.getenv("AUTH0_AUDIENCE"),
            realm="Username-Password-Authentication"
        )

        # Check if email is verified before allowing sign in
        id_token = auth0_response.get("id_token")
        if id_token:
            # We can decode without verifying signature here because it came directly from Auth0 over secure HTTPS
            token_payload = jwt.decode(id_token, options={"verify_signature": False})
            if not token_payload.get("email_verified"):
                raise HTTPException(status_code=403, detail="Email not verified. Please verify your email before signing in.")
            
        access_token = auth0_response.get("access_token")

        # Calculate how long the cookie should live
        if payload.remember_me:
            # 30 days * 24 hours * 60 minutes * 60 seconds
            cookie_lifespan = 30 * 24 * 60 * 60 
        else:
            # Just 24 hours
            cookie_lifespan = 86400

        # SET THE HTTP-ONLY COOKIE
        # If we are on the real server, this will be "production". Otherwise, assume we are coding locally.
        is_production = os.getenv("ENVIRONMENT", "development") == "production"

        response.set_cookie(
            key = "auth_token",
            value = access_token,
            httponly=True,  # Prevents JS from reading the token
            secure=is_production,    # Only send cookie over HTTPS
            samesite=_cookie_samesite(is_production),  # CSRF protection
            max_age=cookie_lifespan # 24 hours
        )
        return {"user": user}

    except HTTPException:
        # Deliberate rejections (e.g. 403 email-not-verified) must reach the client
        # as-is, not be masked as a wrong-password 401 by the handler below.
        raise
    except Exception as e:
        logger.exception(f"Auth0 Login Error: {e}")  # Keep for server logs
        raise HTTPException(status_code=401, detail="Invalid email or password.")

def _cookie_samesite(is_production: bool) -> str:
    """SameSite policy for the auth cookie.

    The SPA calls the API through Vercel's same-origin `/api/v1` rewrite, so
    `lax` is enough and closes the CSRF exposure of `none` (PRA-008). `none` is
    only needed if the frontend calls the API's own domain directly (i.e. the
    Vercel build sets VITE_API_URL to it). Override with COOKIE_SAMESITE.
    """
    if not is_production:
        return "lax"
    value = os.getenv("COOKIE_SAMESITE", "lax").lower()
    return value if value in ("lax", "strict", "none") else "lax"


@router.post("/api/v1/signout")
def sign_out(request: Request, response: Response, session: Session = Depends(get_session)):
    token = request.cookies.get("auth_token")

    if token:
        # Auth0's /oauth/revoke only revokes refresh tokens, not bare access
        # tokens — and login here never requests a refresh token (no
        # offline_access scope), so that call was a silent no-op. Since the
        # access token is a stateless signed JWT, the only way to actually
        # invalidate it is to record it ourselves and reject it on future
        # verification (see get_verified_user / RevokedToken).
        try:
            payload = jwt.decode(token, options={"verify_signature": False})
            exp = payload.get("exp")
            expires_at = (
                datetime.fromtimestamp(exp, tz=timezone.utc)
                if exp
                else datetime.now(timezone.utc)
            )
            revoke_token(session, token, expires_at)
        except Exception:
            pass  # revocation is best-effort; always clear the cookie regardless

    # The deletion Set-Cookie must carry the same secure/samesite attributes as
    # the signin cookie: in production the cookie is SameSite=None; Secure, and
    # browsers reject a cross-site deletion header that lacks those flags,
    # leaving the user logged in.
    is_production = os.getenv("ENVIRONMENT", "development") == "production"
    response.delete_cookie(
        "auth_token",
        httponly=True,
        secure=is_production,
        samesite=_cookie_samesite(is_production),
    )
    return {"message": "Logged out successfully"}

@router.post("/api/v1/forgot-password")
@limiter.limit("3/minute")  # Rate limit to prevent abuse
def forgot_password(request: Request, payload: ForgotPassword):
    domain = os.getenv("AUTH0_DOMAIN")
    client_id = os.getenv("AUTH0_M2M_ID") 
    
    url = f"https://{domain}/dbconnections/change_password"
    data = {
        "client_id": client_id,
        "email": payload.email.lower().strip(),
        "connection": "Username-Password-Authentication"
    }
    
    # Trigger the email from Auth0
    response = requests.post(url, json=data)
    
    # SECURITY BEST PRACTICE: Always return a generic success message.
    # If you return a 404 "User not found", hackers can use this to guess 
    # which emails are registered in your database (Email Enumeration).
    return {"message": "If an account with that email exists, a password reset link has been sent."}


RESEND_VERIFICATION_MESSAGE = (
    "If an unverified account with that email exists, a new verification email has been sent."
)


# Per-email throttle, on top of the per-IP slowapi limit, so one address can't be
# spammed from many IPs. In-memory (per process) — enough for the single Render
# instance; swap for Redis if the API is ever scaled out.
RESEND_PER_EMAIL_LIMIT = 3
RESEND_PER_EMAIL_WINDOW_SECONDS = 3600
_resend_by_email: dict[str, deque] = {}
_resend_lock = threading.Lock()


def _per_email_allowed(email: str) -> bool:
    now = time.monotonic()
    with _resend_lock:
        hits = _resend_by_email.setdefault(email, deque())
        while hits and now - hits[0] > RESEND_PER_EMAIL_WINDOW_SECONDS:
            hits.popleft()
        if len(hits) >= RESEND_PER_EMAIL_LIMIT:
            return False
        hits.append(now)
        return True


def _send_verification_email(email: str) -> None:
    """Background job: look the address up in Auth0 and trigger the email.

    Only for the database-connection identity ("auth0|…"), only if it is not yet
    verified and not blocked. Every failure is logged and swallowed; the email
    itself is never logged (PII).
    """
    admin = get_auth0_admin()
    if admin is None:
        logger.error("resend-verification: Auth0 management client unavailable")
        return
    try:
        users = admin.users.list_users_by_email(
            email=email, fields="user_id,email_verified,blocked", include_fields=True
        ) or []
    except Exception as e:  # timeouts, 429, 5xx …
        logger.warning(f"resend-verification: Auth0 lookup failed: {type(e).__name__}: {e}")
        return

    # One address can map to several Auth0 users (e.g. a Google login and a
    # database user); only the database user has a password-flow verification.
    for user in users:
        user_id = getattr(user, "user_id", None)
        if not user_id or not user_id.startswith("auth0|"):
            continue
        if getattr(user, "email_verified", False) or getattr(user, "blocked", False):
            continue
        try:
            admin.jobs.verification_email.create(user_id=user_id)
            logger.info("resend-verification: verification job created")
        except Exception as e:
            logger.warning(f"resend-verification: Auth0 job failed: {type(e).__name__}: {e}")


@router.post("/api/v1/resend-verification")
@limiter.limit("3/hour")  # Per-IP; each call can send an email
def resend_verification(request: Request, payload: ResendVerification, background_tasks: BackgroundTasks):
    """Re-send the Auth0 verification email.

    Always the same generic 200, whether the account exists (in Auth0 or our DB),
    is already verified, is blocked, is throttled per email, or Auth0 fails, so
    it can't be used to enumerate emails. The Auth0 calls run after the response
    is sent, so response time doesn't depend on the outcome either.
    """
    if _per_email_allowed(payload.email):
        background_tasks.add_task(_send_verification_email, payload.email)
    else:
        logger.info("resend-verification: per-email limit reached")
    return {"message": RESEND_VERIFICATION_MESSAGE}


@router.get("/api/v1/me", response_model=MeResponse)
def get_my_profile(current_user: User = Depends(get_verified_user), session: Session = Depends(get_session)):
    """
    Returns the current user's profile based on the JWT in the Authorization header,
    plus their AI entitlement (the frontend shows or hides AI features from it).
    """
    entitlement = ai_entitlement(current_user, session)
    return MeResponse(
        **current_user.model_dump(),
        has_ai_access=entitlement.allowed,
        ai_access_source=entitlement.source,
        ai_monthly_quota=entitlement.monthly_quota,
        ai_messages_used=messages_used(session, current_user.id),
    )
