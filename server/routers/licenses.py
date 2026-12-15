"""Institution-wide AI licenses (moderators only).

A license gives every student account on one email domain the AI companion
for a date range, optionally capped per student per month. A student council
paying for its students is the intended case. See utils/ai_access.py for how
a license turns into access.

  GET   /api/v1/licenses                    list, newest first
  POST  /api/v1/licenses                    create
  PATCH /api/v1/licenses/{id}               change any field (extend, end early, re-cap)
  GET   /api/v1/licenses/{id}/usage?month=  usage report for one month

Two licenses for the same domain may not overlap in time (409), so a student
is never covered twice with different caps. Every create/update is audited
(create_license / update_license, target_type "license").
"""
from datetime import date, datetime
from typing import Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func, literal
from sqlmodel import Session, select

from database import get_session
from models import AiUsage, AuditLog, InstitutionLicense, User
from schemas import LicenseCreate, LicenseResponse, LicenseUpdate, LicenseUsage
from utils.ai_access import license_status, month_start, utc_today
from utils.auth_utils import get_moderator_user

router = APIRouter(tags=["Licenses"])

OVERLAP = "Another license for this domain already covers some of these dates."


def _response(lic: InstitutionLicense) -> LicenseResponse:
    return LicenseResponse(
        id=lic.id, name=lic.name, email_domain=lic.email_domain,
        starts_on=lic.starts_on, ends_on=lic.ends_on,
        monthly_ai_quota=lic.monthly_ai_quota,
        status=license_status(lic), created_at=lic.created_at,
    )


def _overlaps(session: Session, domain: str, starts_on: date, ends_on: date,
              exclude_id: Optional[UUID] = None) -> bool:
    stmt = select(InstitutionLicense.id).where(
        InstitutionLicense.email_domain == domain,
        InstitutionLicense.starts_on <= ends_on,
        InstitutionLicense.ends_on >= starts_on,
    )
    if exclude_id:
        stmt = stmt.where(InstitutionLicense.id != exclude_id)
    return session.exec(stmt).first() is not None


def _jsonable(value):
    return value.isoformat() if isinstance(value, date) else value


def _audit(session: Session, actor: User, action: str, lic: InstitutionLicense, meta: dict) -> None:
    session.add(AuditLog(
        actor_id=actor.id, actor_name=actor.name, action=action,
        target_type="license", target_ids=[str(lic.id)],
        meta_data={k: _jsonable(v) for k, v in meta.items()},
    ))


def _get(session: Session, license_id: UUID) -> InstitutionLicense:
    lic = session.get(InstitutionLicense, license_id)
    if not lic:
        raise HTTPException(status_code=404, detail="License not found.")
    return lic


@router.get("/api/v1/licenses", response_model=list[LicenseResponse])
def list_licenses(session: Session = Depends(get_session), _: User = Depends(get_moderator_user)):
    rows = session.exec(
        select(InstitutionLicense).order_by(InstitutionLicense.starts_on.desc(), InstitutionLicense.created_at.desc())
    ).all()
    return [_response(lic) for lic in rows]


@router.post("/api/v1/licenses", response_model=LicenseResponse, status_code=201)
def create_license(
    payload: LicenseCreate,
    session: Session = Depends(get_session),
    moderator: User = Depends(get_moderator_user),
):
    if _overlaps(session, payload.email_domain, payload.starts_on, payload.ends_on):
        raise HTTPException(status_code=409, detail=OVERLAP)
    lic = InstitutionLicense(**payload.model_dump())
    session.add(lic)
    session.flush()
    _audit(session, moderator, "create_license", lic, payload.model_dump())
    session.commit()
    session.refresh(lic)
    return _response(lic)


@router.patch("/api/v1/licenses/{license_id}", response_model=LicenseResponse)
def update_license(
    license_id: UUID,
    payload: LicenseUpdate,
    session: Session = Depends(get_session),
    moderator: User = Depends(get_moderator_user),
):
    lic = _get(session, license_id)
    changes = {
        f: getattr(payload, f) for f in payload.model_fields_set
        if getattr(payload, f) != getattr(lic, f)
    }
    if not changes:
        return _response(lic)

    merged = {f: changes.get(f, getattr(lic, f)) for f in ("email_domain", "starts_on", "ends_on")}
    if merged["ends_on"] < merged["starts_on"]:
        raise HTTPException(status_code=422, detail="ends_on must be on or after starts_on")
    if _overlaps(session, merged["email_domain"], merged["starts_on"], merged["ends_on"], exclude_id=lic.id):
        raise HTTPException(status_code=409, detail=OVERLAP)

    before = {f: getattr(lic, f) for f in changes}
    for f, v in changes.items():
        setattr(lic, f, v)
    session.add(lic)
    _audit(session, moderator, "update_license", lic, {
        "before": {k: _jsonable(v) for k, v in before.items()},
        "after": {k: _jsonable(v) for k, v in changes.items()},
    })
    session.commit()
    session.refresh(lic)
    return _response(lic)


@router.get("/api/v1/licenses/{license_id}/usage", response_model=LicenseUsage)
def license_usage(
    license_id: UUID,
    month: Optional[str] = Query(default=None, pattern=r"^\d{4}-(0[1-9]|1[0-2])$",
                                 description="YYYY-MM; defaults to the current month"),
    session: Session = Depends(get_session),
    _: User = Depends(get_moderator_user),
):
    lic = _get(session, license_id)
    first = (datetime.strptime(month, "%Y-%m").date() if month else month_start(utc_today()))

    on_domain = (User.role == "STUDENT") & func.lower(User.email).endswith("@" + lic.email_domain)
    eligible = session.exec(select(func.count()).select_from(User).where(on_domain)).one()

    usage = (
        select(AiUsage.messages)
        .join(User, User.id == AiUsage.user_id)
        .where(on_domain, AiUsage.month == first, AiUsage.messages > 0)
        .subquery()
    )
    at_quota = (
        func.count().filter(usage.c.messages >= lic.monthly_ai_quota)
        if lic.monthly_ai_quota else literal(0)
    )
    active, messages, capped = session.exec(
        select(func.count(), func.coalesce(func.sum(usage.c.messages), 0), at_quota).select_from(usage)
    ).one()

    return LicenseUsage(
        license_id=lic.id, month=first, eligible_students=eligible,
        active_students=active, ai_messages=messages, students_at_quota=capped,
    )
