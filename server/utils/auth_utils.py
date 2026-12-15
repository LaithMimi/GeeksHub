import hashlib
import jwt
import requests
import os
from datetime import datetime, timezone
from fastapi import HTTPException, Security, Depends, Request
from fastapi.security import HTTPBearer
from sqlmodel import Session, select
from sqlalchemy import delete
from models import User, RevokedToken
from database import get_session
from dataclasses import dataclass
from utils.ai_access import AiEntitlement, ai_entitlement
import logging
logger = logging.getLogger("geekshub.auth_utils")

token_auth_scheme = HTTPBearer()

_jwks_client = None


def hash_token(token: str) -> str:
    """Store a digest, never the raw token, in the revocation table."""
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def revoke_token(session: Session, token: str, expires_at: datetime) -> None:
    """Record a token as revoked so get_verified_user rejects it despite a valid signature."""
    # Opportunistic cleanup so this table doesn't grow unbounded.
    session.execute(
        delete(RevokedToken).where(RevokedToken.expires_at < datetime.now(timezone.utc))
    )

    session.add(RevokedToken(token_hash=hash_token(token), expires_at=expires_at))
    session.commit()

def get_jwks_client():
    """Fetches the JWKS client once and caches it in memory."""
    global _jwks_client
    if _jwks_client is None:
        domain = os.getenv("AUTH0_DOMAIN")
        jwks_url = f"https://{domain}/.well-known/jwks.json"
        # Tell the client to cache the keys for 3600 seconds (1 hour)
        _jwks_client = jwt.PyJWKClient(jwks_url, cache_keys=True, lifespan=3600)
    return _jwks_client

# Clock-skew allowance between Auth0's `iat` and our `created_at`.
TOKEN_ACCOUNT_SKEW_SECONDS = 5


def issued_before_account(iat, created_at: datetime | None) -> bool:
    """True when a token's issue time predates the user row it resolves to."""
    if iat is None or created_at is None:
        return False
    if created_at.tzinfo is None:
        created_at = created_at.replace(tzinfo=timezone.utc)  # stored as naive UTC
    try:
        issued = datetime.fromtimestamp(float(iat), tz=timezone.utc)
    except (TypeError, ValueError, OverflowError):
        return False
    return (created_at - issued).total_seconds() > TOKEN_ACCOUNT_SKEW_SECONDS


# Utility function to verify Auth0 JWT and retrieve the corresponding user from the database
def get_verified_user(request: Request,
    session: Session = Depends(get_session)):
    token = request.cookies.get("auth_token")

    # First check for token in cookies, then fallback to Authorization header (for API clients)
    if not token:
        auth_header = request.headers.get("Authorization")
        if auth_header and auth_header.startswith("Bearer "):
            token = auth_header.split(" ")[1]
    
    if not token:
        raise HTTPException(status_code=401, detail="Not authenticated: No cookie or header found")

    domain = os.getenv("AUTH0_DOMAIN")
    audience = os.getenv("AUTH0_AUDIENCE")

    try:
        # 1. Get Auth0 Public Keys to verify the token is real
        jwks_client = get_jwks_client()
        signing_key = jwks_client.get_signing_key_from_jwt(token)

        # 2. Decode and validate the token
        payload = jwt.decode(
            token,
            signing_key.key,
            algorithms=["RS256"],
            audience=audience,
            issuer=f"https://{domain}/"
        )

        # 2b. Reject tokens revoked at signout — Auth0 can't invalidate a bare
        # access token server-side, so a signed-out token is otherwise still
        # cryptographically valid until it naturally expires.
        if session.get(RevokedToken, hash_token(token)):
            raise HTTPException(status_code=401, detail="Token has been revoked.")

        # 3. Check if user exists in our Neon DB
        auth0_id = payload.get("sub")
        statement = select(User).where(User.auth0_id == auth0_id)
        user = session.exec(statement).first()
        
        if not user:
            raise HTTPException(status_code=403, detail="User not registered in local database.")

        # 3b. A token issued before this DB row existed belongs to an earlier
        # account on the same Auth0 identity (deleted via DELETE /me, then
        # re-adopted at signup). It must not unlock the new account.
        if issued_before_account(payload.get("iat"), user.created_at):
            raise HTTPException(status_code=401, detail="Token predates this account.")

        return user

    except HTTPException:
        # Deliberate rejections (revoked token, user-not-registered) must reach
        # the client as-is, not be masked as a generic "Authentication failed".
        raise
    except Exception as e:
        logger.exception(f"JWT verification failed: {e}")  # Keep for server logs
        raise HTTPException(status_code=401, detail="Authentication failed.")
    
def get_admin_user(current_user: User = Depends(get_verified_user)):
    """Admin-level gate. Hierarchy: STUDENT < ADMIN < MODERATOR — moderators inherit admin privileges."""
    if current_user.role not in ("ADMIN", "MODERATOR"):
        raise HTTPException(status_code=403, detail="You don't have permission to do this. Admin access is required.")
    return current_user

def get_moderator_user(current_user: User = Depends(get_verified_user)):
    """Moderator-only gate — the top role. Admins are NOT allowed."""
    if current_user.role != "MODERATOR":
        raise HTTPException(status_code=403, detail="Moderator privileges required.")
    return current_user


def has_ai_access(user: User, session: Session) -> bool:
    """Single source of truth for AI entitlement: staff, a personal subscription,
    or an active institution license for the user's email domain (see
    utils/ai_access.py). The frontend reads the result from /me (hasAiAccess)."""
    return ai_entitlement(user, session).allowed


@dataclass(frozen=True)
class AiAccess:
    user: User
    entitlement: AiEntitlement


def get_ai_access(
    current_user: User = Depends(get_verified_user),
    session: Session = Depends(get_session),
) -> AiAccess:
    """AI gate. 402 (not 401) so the frontend doesn't treat it as a logout."""
    entitlement = ai_entitlement(current_user, session)
    if not entitlement.allowed:
        raise HTTPException(status_code=402, detail="An active subscription is required to use AI features.")
    return AiAccess(current_user, entitlement)


def get_subscribed_user(access: AiAccess = Depends(get_ai_access)) -> User:
    """Same gate as get_ai_access, for routes that only need the user."""
    return access.user
