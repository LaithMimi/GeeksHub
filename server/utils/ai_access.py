"""Who may use the AI companion, and how much.

Access comes from exactly one source, checked in this order:
  staff         - ADMIN / MODERATOR, no cap
  subscription  - user.is_subscribed (set by a moderator), no cap
  license       - an active InstitutionLicense for the user's email domain,
                  capped at license.monthly_ai_quota messages per calendar month

Usage is counted for everyone in ai_usage (one row per user per UTC month) so
license usage reports work; the cap is enforced only for license users.
"""
from dataclasses import dataclass
from datetime import date, datetime, timezone
from typing import Literal, Optional
from uuid import UUID

from sqlalchemy import text
from sqlmodel import Session, select

from models import AiUsage, InstitutionLicense, User

AccessSource = Literal["staff", "subscription", "license"]


@dataclass(frozen=True)
class AiEntitlement:
    source: Optional[AccessSource]
    monthly_quota: Optional[int] = None  # None = no cap
    license_id: Optional[UUID] = None

    @property
    def allowed(self) -> bool:
        return self.source is not None


def utc_today() -> date:
    return datetime.now(timezone.utc).date()


def month_start(day: date) -> date:
    return day.replace(day=1)


def email_domain(email: str) -> str:
    return email.rsplit("@", 1)[-1].strip().lower()


def license_status(lic: InstitutionLicense, today: Optional[date] = None) -> Literal["scheduled", "active", "expired"]:
    today = today or utc_today()
    if today < lic.starts_on:
        return "scheduled"
    if today > lic.ends_on:
        return "expired"
    return "active"


def active_license_for(session: Session, domain: str, today: Optional[date] = None) -> Optional[InstitutionLicense]:
    today = today or utc_today()
    return session.exec(
        select(InstitutionLicense)
        .where(
            InstitutionLicense.email_domain == domain,
            InstitutionLicense.starts_on <= today,
            InstitutionLicense.ends_on >= today,
        )
        # The API refuses overlaps; if one slips in, the latest-ending wins.
        .order_by(InstitutionLicense.ends_on.desc())
    ).first()


def ai_entitlement(user: User, session: Session, today: Optional[date] = None) -> AiEntitlement:
    if user.role in ("ADMIN", "MODERATOR"):
        return AiEntitlement("staff")
    if user.is_subscribed:
        return AiEntitlement("subscription")
    lic = active_license_for(session, email_domain(user.email), today)
    if lic:
        return AiEntitlement("license", lic.monthly_ai_quota, lic.id)
    return AiEntitlement(None)


def messages_used(session: Session, user_id: UUID, today: Optional[date] = None) -> int:
    row = session.get(AiUsage, (user_id, month_start(today or utc_today())))
    return row.messages if row else 0


# One statement so two concurrent requests can't both take the last message:
# the conflict branch only increments while under the cap, and RETURNING is
# empty when it didn't.
_RESERVE = text("""
    INSERT INTO ai_usage (user_id, month, messages) VALUES (:user_id, :month, 1)
    ON CONFLICT (user_id, month) DO UPDATE
        SET messages = ai_usage.messages + 1
        WHERE CAST(:quota AS INTEGER) IS NULL OR ai_usage.messages < CAST(:quota AS INTEGER)
    RETURNING messages
""")

_REFUND = text("""
    UPDATE ai_usage SET messages = GREATEST(messages - 1, 0)
    WHERE user_id = :user_id AND month = :month
""")


def reserve_ai_message(session: Session, user_id: UUID, quota: Optional[int], today: Optional[date] = None) -> bool:
    """Count one message against this month. False (and nothing counted) when
    the user is already at quota. Commits."""
    month = month_start(today or utc_today())
    if quota is not None and quota < 1:
        return False
    row = session.execute(_RESERVE, {"user_id": user_id, "month": month, "quota": quota}).first()
    session.commit()
    return row is not None


def refund_ai_message(session: Session, user_id: UUID, today: Optional[date] = None) -> None:
    """Give back a reserved message when the AI call failed. Commits."""
    session.execute(_REFUND, {"user_id": user_id, "month": month_start(today or utc_today())})
    session.commit()
