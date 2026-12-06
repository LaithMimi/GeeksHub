"""Reports on a file (B3).

Any signed-in user can report a file as wrong, outdated, a duplicate, a
copyright problem, or something else. A student has at most one open report
per file (409 on a second); once staff close it they may report again.

Staff (ADMIN, MODERATOR) list reports and close them:
  resolve  - the problem was real. With delete_file the file is removed
             through the same path as the admin delete (B0), which also
             closes every other open report on it.
  dismiss  - nothing to change.

Every close is audited (resolve_report / dismiss_report, target_type
"report") and notifies the reporter (report_outcome). A file delete adds the
usual "Delete" audit entry as well.
"""
from datetime import datetime, timezone
from typing import Literal, Optional
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, Request
from sqlalchemy import func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import aliased
from sqlmodel import Session, select

from database import get_session
from models import AuditLog, Course, Material, MaterialReport, User
from routers.account import _user_or_ip
from routers.auth import limiter
from routers.files import delete_blob_quietly, remove_material
from schemas import ReportCreate, ReportCreated, ReportDecision, ReportPerson, ReportResponse
from utils.auth_utils import get_admin_user, get_verified_user
from utils.notify import notify

router = APIRouter(tags=["Reports"])

ALREADY_OPEN = "You already have an open report on this file."


def _utc(dt: Optional[datetime]) -> Optional[datetime]:
    """Stored times are naive UTC; tag them so clients don't read local time."""
    if dt is None:
        return None
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def _file_link(material: Material) -> str:
    return f"/courses/{material.course_id}/files/{material.id}"


def _person(user: Optional[User]) -> Optional[ReportPerson]:
    return ReportPerson(id=user.id, name=user.name) if user else None


def _has_open_report(session: Session, file_id: UUID, user_id: UUID) -> bool:
    return session.exec(
        select(MaterialReport.id).where(
            MaterialReport.material_id == file_id,
            MaterialReport.reporter_id == user_id,
            MaterialReport.status == "open",
        )
    ).first() is not None


# ---------------------------------------------------------------------------
# Student: report a file
# ---------------------------------------------------------------------------

@router.post("/api/v1/files/{file_id}/report", status_code=201, response_model=ReportCreated)
# shared_limit: one budget per user across all files (a plain limit is keyed by URL)
@limiter.shared_limit("10/hour", scope="report_file", key_func=_user_or_ip)
def report_file(
    request: Request,
    file_id: UUID,
    payload: ReportCreate,
    session: Session = Depends(get_session),
    user: User = Depends(get_verified_user),
):
    if not session.get(Material, file_id):
        raise HTTPException(status_code=404, detail="File not found")

    if _has_open_report(session, file_id, user.id):
        raise HTTPException(status_code=409, detail=ALREADY_OPEN)

    report = MaterialReport(
        material_id=file_id,
        reporter_id=user.id,
        reason=payload.reason,
        details=payload.details,
    )
    session.add(report)
    try:
        session.commit()
    except IntegrityError:
        # Two submits raced past the check; the partial unique index caught it.
        session.rollback()
        raise HTTPException(status_code=409, detail=ALREADY_OPEN)
    return ReportCreated(id=report.id, status="open")


# ---------------------------------------------------------------------------
# Staff: list and close
# ---------------------------------------------------------------------------

@router.get("/api/v1/admin/reports/count")
def count_open_reports(
    session: Session = Depends(get_session),
    admin: User = Depends(get_admin_user),
):
    """Open reports, for the dashboard badge."""
    n = session.exec(
        select(func.count()).select_from(MaterialReport).where(MaterialReport.status == "open")
    ).one()
    return {"open": n}


@router.get("/api/v1/admin/reports", response_model=list[ReportResponse])
def list_reports(
    status: Literal["open", "resolved", "dismissed", "all"] = Query("open"),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    session: Session = Depends(get_session),
    admin: User = Depends(get_admin_user),
):
    """Reports with their file, course and people. Open ones oldest first
    (a queue); closed ones most recently closed first (a history)."""
    Reporter, Uploader, Resolver = aliased(User), aliased(User), aliased(User)
    open_counts = (
        select(MaterialReport.material_id, func.count().label("n"))
        .where(MaterialReport.status == "open")
        .group_by(MaterialReport.material_id)
        .subquery()
    )
    stmt = (
        select(MaterialReport, Material, Course, Reporter, Uploader, Resolver, open_counts.c.n)
        .join(Material, Material.id == MaterialReport.material_id)
        .join(Course, Course.id == Material.course_id)
        .outerjoin(Reporter, Reporter.id == MaterialReport.reporter_id)
        .outerjoin(Uploader, Uploader.id == Material.uploader_id)
        .outerjoin(Resolver, Resolver.id == MaterialReport.resolved_by)
        .outerjoin(open_counts, open_counts.c.material_id == MaterialReport.material_id)
    )
    if status == "open":
        stmt = stmt.where(MaterialReport.status == "open").order_by(MaterialReport.created_at.asc())
    else:
        if status != "all":
            stmt = stmt.where(MaterialReport.status == status)
        stmt = stmt.order_by(
            MaterialReport.resolved_at.desc().nulls_first(), MaterialReport.created_at.desc()
        )

    # id as a final tie-break keeps pages stable when timestamps are equal.
    rows = session.exec(stmt.order_by(MaterialReport.id).offset(offset).limit(limit)).all()
    return [
        ReportResponse(
            id=r.id,
            materialId=m.id,
            materialTitle=m.title,
            courseId=c.id,
            courseName=c.name,
            courseNameHe=c.name_he,
            courseNameAr=c.name_ar,
            uploader=_person(uploader),
            reporter=_person(reporter),
            reason=r.reason,
            details=r.details,
            status=r.status,
            resolvedBy=_person(resolver),
            resolvedAt=_utc(r.resolved_at),
            resolutionNote=r.resolution_note,
            createdAt=_utc(r.created_at),
            openOnFile=n or 0,
        )
        for r, m, c, reporter, uploader, resolver, n in rows
    ]


def _get_open_report(session: Session, report_id: UUID) -> tuple[MaterialReport, Material]:
    """Lock the report's file, then the report, and check it's still open.

    Every close locks in the same order (file, then reports on it), so two
    staff acting on reports of the same file queue up instead of deadlocking.
    The second one sees the committed result: the report closed (409) or the
    file and its reports deleted (404). Either way it can't notify the reporter
    or delete the file a second time.
    """
    material_id = session.exec(
        select(MaterialReport.material_id).where(MaterialReport.id == report_id)
    ).first()
    if material_id is None:
        raise HTTPException(status_code=404, detail="Report not found")
    material = session.exec(
        select(Material).where(Material.id == material_id).with_for_update()
    ).first()
    report = session.exec(
        select(MaterialReport).where(MaterialReport.id == report_id).with_for_update()
    ).first()
    if material is None or report is None:
        # Deleted (with its reports) by a close that committed while we waited.
        raise HTTPException(status_code=404, detail="Report not found")
    if report.status != "open":
        raise HTTPException(status_code=409, detail="This report is already closed.")
    return report, material


def _close(report: MaterialReport, status: str, staff: User, note: Optional[str], now: datetime) -> None:
    report.status = status
    report.resolved_by = staff.id
    report.resolved_at = now
    report.resolution_note = note


def _notify_reporter(session: Session, background_tasks: BackgroundTasks, report: MaterialReport,
                     material: Material, outcome: str, note: Optional[str]) -> None:
    if report.reporter_id is None:
        return  # reporter's account was deleted
    reporter = session.get(User, report.reporter_id)
    if reporter is None:
        return
    notify(
        session, background_tasks, reporter, "report_outcome",
        {"title": material.title, "outcome": outcome, "note": note},
        # A removed file has nowhere to link to.
        link=None if outcome == "removed" else _file_link(material),
    )


def _audit(session: Session, staff: User, action: str, report: MaterialReport,
           material: Material, note: Optional[str], **extra) -> None:
    session.add(AuditLog(
        actor_id=staff.id,
        actor_name=staff.name,
        action=action,
        target_type="report",
        target_ids=[str(report.id)],
        meta_data={
            "targetName": material.title,
            "materialId": str(material.id),
            "reportReason": report.reason,
            "note": note,
            **extra,
        },
    ))


@router.post("/api/v1/admin/reports/{report_id}/resolve")
def resolve_report(
    report_id: UUID,
    payload: ReportDecision,
    background_tasks: BackgroundTasks,
    session: Session = Depends(get_session),
    admin: User = Depends(get_admin_user),
):
    report, material = _get_open_report(session, report_id)
    now = datetime.now(timezone.utc)

    if not payload.delete_file:
        _close(report, "resolved", admin, payload.note, now)
        _audit(session, admin, "resolve_report", report, material, payload.note, deletedFile=False)
        _notify_reporter(session, background_tasks, report, material, "resolved", payload.note)
        session.commit()
        return {"status": "resolved", "deletedFile": False, "closed": 1}

    # Deleting the file settles every open report on it: tell each reporter
    # before the reports go with the file (CASCADE).
    open_reports = session.exec(
        select(MaterialReport).where(
            MaterialReport.material_id == material.id,
            MaterialReport.status == "open",
        ).with_for_update()
    ).all()
    for r in open_reports:
        _close(r, "resolved", admin, payload.note, now)
        _notify_reporter(session, background_tasks, r, material, "removed", payload.note)
    _audit(session, admin, "resolve_report", report, material, payload.note,
           deletedFile=True, closedReports=len(open_reports))
    blob_path = remove_material(session, admin, material, {"reportId": str(report.id)})
    session.commit()
    delete_blob_quietly(blob_path)
    return {"status": "resolved", "deletedFile": True, "closed": len(open_reports)}


@router.post("/api/v1/admin/reports/{report_id}/dismiss")
def dismiss_report(
    report_id: UUID,
    payload: ReportDecision,
    background_tasks: BackgroundTasks,
    session: Session = Depends(get_session),
    admin: User = Depends(get_admin_user),
):
    if payload.delete_file:
        raise HTTPException(status_code=400, detail="A dismissed report can't delete the file.")
    report, material = _get_open_report(session, report_id)

    _close(report, "dismissed", admin, payload.note, datetime.now(timezone.utc))
    _audit(session, admin, "dismiss_report", report, material, payload.note)
    _notify_reporter(session, background_tasks, report, material, "dismissed", payload.note)
    session.commit()
    return {"status": "dismissed", "closed": 1}
