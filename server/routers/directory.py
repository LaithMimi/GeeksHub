"""
Directory management.

Exposes /api/v1/directory/*. Role hierarchy: STUDENT < ADMIN < MODERATOR.
- /stats and /users/* are MODERATOR-only (user management is moderator work).
- Majors, lecturers, courses, and lecturer<->course assignments are ADMIN-level
  (moderators inherit admin privileges). Reuses the existing CourseLecturer
  junction model — no new table.
"""

import logging
import re
from datetime import datetime, timezone, timedelta
from uuid import UUID
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from sqlmodel import Session, select, func
from sqlalchemy import delete, update
from sqlalchemy.exc import IntegrityError

from database import get_session
from models import (
    User,
    Major,
    MaterialReport,
    Course,
    CourseMajor,
    Lecturer,
    CourseLecturer,
    Material,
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
from utils.shared import get_bucket
from schemas import (
    ModeratorUserUpdate,
    LecturerCreate,
    LecturerUpdate,
    CourseCreate,
    CourseUpdate,
    MajorCreate,
    apply_translated_names,
    MajorUpdate,
)
from utils.auth_utils import get_admin_user, get_moderator_user

logger = logging.getLogger("geekshub.directory")
router = APIRouter(prefix="/api/v1/directory", tags=["Directory"])


def sanitize_like(value: str) -> str:
    """Escape SQL LIKE wildcard characters."""
    return value.replace("%", r"\%").replace("_", r"\_")


def slugify(value: str) -> str:
    """URL-friendly slug from a name, e.g. "Software Engineering" -> "software-engineering"."""
    slug = re.sub(r"[^a-z0-9]+", "-", value.lower()).strip("-")
    return slug or "major"


# ---------------------------------------------------------------------------
# Stats
# ---------------------------------------------------------------------------

@router.get("/stats")
def get_moderator_stats(
    session: Session = Depends(get_session),
    mod: User = Depends(get_moderator_user),
):
    week_start = datetime.now(timezone.utc) - timedelta(days=7)
    return {
        "total_users": session.exec(select(func.count(User.id))).one(),
        "total_lecturers": session.exec(select(func.count(Lecturer.id))).one(),
        "total_courses": session.exec(select(func.count(Course.id))).one(),
        "new_users_this_week": session.exec(
            select(func.count(User.id)).where(User.created_at >= week_start)
        ).one(),
    }


# ---------------------------------------------------------------------------
# Users
# ---------------------------------------------------------------------------

@router.get("/users")
def list_users(
    search: Optional[str] = Query(None),
    role: Optional[str] = Query(None),
    major_id: Optional[UUID] = Query(None),
    subscribed: Optional[bool] = Query(None),
    session: Session = Depends(get_session),
    mod: User = Depends(get_moderator_user),
):
    """Returns users with their major name, filterable by search/role/major/subscription."""
    statement = select(User, Major).join(
        Major, User.major_id == Major.id, isouter=True
    )
    if search:
        safe = sanitize_like(search)
        statement = statement.where(
            User.name.ilike(f"%{safe}%") | User.email.ilike(f"%{safe}%")
        )
    if role:
        statement = statement.where(User.role == role.upper())
    if major_id:
        statement = statement.where(User.major_id == major_id)
    if subscribed is not None:
        statement = statement.where(User.is_subscribed == subscribed)

    statement = statement.order_by(User.created_at.desc())
    rows = session.exec(statement).all()
    return [
        {
            "id": user.id,
            "name": user.name,
            "email": user.email,
            "role": user.role,
            "major_id": user.major_id,
            "major_name": major.name if major else None,
            "major_name_he": major.name_he if major else None,
            "major_name_ar": major.name_ar if major else None,
            "total_points": user.total_points,
            "is_subscribed": user.is_subscribed,
            "created_at": user.created_at,
        }
        for user, major in rows
    ]


@router.put("/users/{user_id}")
def update_user(
    user_id: UUID,
    payload: ModeratorUserUpdate,
    session: Session = Depends(get_session),
    mod: User = Depends(get_moderator_user),
):
    user = session.get(User, user_id)
    if not user:
        raise HTTPException(status_code=404, detail="User not found.")

    # A moderator may not change their own role — prevents accidentally
    # demoting the last moderator and locking user management.
    if user.id == mod.id and payload.role is not None and payload.role != user.role:
        raise HTTPException(status_code=400, detail="You cannot change your own role.")

    role_change = payload.role is not None and payload.role != user.role
    if role_change:
        user = _lock_actor_and_target(session, mod, user_id)
        # Re-check against the row read under the lock: a concurrent request may
        # already have made this change, and auditing "ADMIN → ADMIN" is wrong.
        role_change = payload.role != user.role

    old_role = user.role
    old_name = user.name
    if payload.name is not None:
        user.name = payload.name
    # Distinguish "field omitted" (leave unchanged) from "field set to null"
    # (clear the major). A bare `is not None` check makes clearing impossible.
    if "majorId" in payload.model_fields_set:
        if payload.majorId is not None and not session.get(Major, payload.majorId):
            raise HTTPException(status_code=400, detail="Major not found.")
        user.major_id = payload.majorId
    if role_change:
        user.role = payload.role
        session.add(AuditLog(
            actor_id=mod.id,
            actor_name=mod.name,
            action="change_role",
            target_type="user",
            target_ids=[str(user.id)],
            meta_data={"targetName": old_name, "from": old_role, "to": payload.role},
        ))
    if payload.isSubscribed is not None and payload.isSubscribed != user.is_subscribed:
        user.is_subscribed = payload.isSubscribed
        session.add(AuditLog(
            actor_id=mod.id,
            actor_name=mod.name,
            action="grant_subscription" if payload.isSubscribed else "revoke_subscription",
            target_type="user",
            target_ids=[str(user.id)],
            meta_data={"targetName": user.name, "email": user.email},
        ))

    session.add(user)
    session.commit()
    session.refresh(user)
    return {
        "id": user.id,
        "name": user.name,
        "email": user.email,
        "role": user.role,
        "major_id": user.major_id,
        "total_points": user.total_points,
        "is_subscribed": user.is_subscribed,
        "created_at": user.created_at,
    }


def _lock_actor_and_target(session: Session, mod: User, target_id: UUID) -> User:
    """
    Locks the acting moderator's row and the target's row, in id order so two
    moderators acting on each other queue up instead of deadlocking, then
    re-checks the actor is still a moderator.

    Without this, two moderators demoting (or deleting) each other at the same
    moment would both pass the role gate and leave no moderator at all; the
    self-change guards only protect against acting on yourself.

    Returns the target as freshly read under the lock.
    """
    rows = session.exec(
        select(User)
        .where(User.id.in_([mod.id, target_id]))
        .order_by(User.id)
        .with_for_update()
        .execution_options(populate_existing=True)
    ).all()
    by_id = {u.id: u for u in rows}
    actor = by_id.get(mod.id)
    if actor is None or actor.role != "MODERATOR":
        raise HTTPException(status_code=403, detail="Moderator privileges required.")
    target = by_id.get(target_id)
    if target is None:
        raise HTTPException(status_code=404, detail="User not found.")
    return target


def _purge_user_data(session: Session, user: User) -> set[str]:
    """
    Deletes every row that references the user so the account itself can go:
    uploads (materials + pending requests), points, activity, notes, settings,
    tasks, notifications, pins, and reports. Audit entries the user wrote as staff
    are kept: the DB nulls actor_id and actor_name stays. Comments are anonymized
    instead of deleted, so replies under them keep their context. Other users'
    recents/notes/viewing sessions on the deleted uploads are removed too (the DB cascades
    them from the material), but their points and fulfilled material-requests
    are detached, not deleted, so nobody else loses history.

    Returns the GCS blob paths of the user's uploads for post-commit cleanup.
    """
    materials = session.exec(
        select(Material.id, Material.file_url).where(Material.uploader_id == user.id)
    ).all()
    requests = session.exec(
        select(FileRequest.id, FileRequest.file_url).where(FileRequest.user_id == user.id)
    ).all()
    request_ids = [r[0] for r in requests]
    blob_paths = {m[1] for m in materials} | {r[1] for r in requests}

    # Other users' chunks/recents/notes/viewing sessions on these materials go
    # with them through ON DELETE CASCADE (migration 0005).

    if request_ids:
        # Detach instead of delete: other users keep their XP history and
        # their material-requests stay fulfilled, just without the pointer.
        session.execute(
            update(PointsTransaction)
            .where(PointsTransaction.request_id.in_(request_ids))
            .values(request_id=None)
        )
        session.execute(
            update(MaterialRequest)
            .where(MaterialRequest.fulfilled_by_request_id.in_(request_ids))
            .values(fulfilled_by_request_id=None)
        )

    # Comments stay in their threads so replies keep context, but nothing of
    # the author is left: body blanked, marked deleted, author detached.
    session.execute(
        update(MaterialComment)
        .where(MaterialComment.user_id == user.id)
        .values(
            body="",
            user_id=None,
            deleted_at=func.coalesce(MaterialComment.deleted_at, datetime.now(timezone.utc)),
        )
    )

    # The user's own rows in every table with a users.id foreign key
    for model, col in (
        (PointsTransaction, PointsTransaction.user_id),
        (UserRecentFile, UserRecentFile.user_id),
        (UserPlatformSession, UserPlatformSession.user_id),
        (UserCourseActivity, UserCourseActivity.user_id),
        (FileViewingSession, FileViewingSession.user_id),
        (UserNote, UserNote.user_id),
        (UserNotification, UserNotification.user_id),
        (PinnedCourse, PinnedCourse.user_id),
        (UserSettings, UserSettings.user_id),
        (UserTask, UserTask.user_id),
        (MaterialRequest, MaterialRequest.requested_by),
        (FeedbackSubmission, FeedbackSubmission.user_id),
        (MaterialReport, MaterialReport.reporter_id),
    ):
        session.execute(delete(model).where(col == user.id))

    session.execute(delete(Material).where(Material.uploader_id == user.id))
    session.execute(delete(FileRequest).where(FileRequest.user_id == user.id))

    return blob_paths


@router.delete("/users/{user_id}", status_code=204)
def delete_user(
    user_id: UUID,
    session: Session = Depends(get_session),
    mod: User = Depends(get_moderator_user),
):
    user = session.get(User, user_id)
    if not user:
        raise HTTPException(status_code=404, detail="User not found.")
    if user.id == mod.id:
        raise HTTPException(status_code=400, detail="You cannot delete your own account.")

    user = _lock_actor_and_target(session, mod, user_id)
    # Name and role only: the account is being erased, so its email is not kept.
    session.add(AuditLog(
        actor_id=mod.id,
        actor_name=mod.name,
        action="delete_user",
        target_type="user",
        target_ids=[str(user.id)],
        meta_data={"targetName": user.name, "role": user.role},
    ))

    try:
        blob_paths = _purge_user_data(session, user)
        session.delete(user)
        session.commit()
    except IntegrityError:
        session.rollback()
        raise HTTPException(
            status_code=409,
            detail="This user has associated data that could not be removed automatically.",
        )

    # Storage cleanup is best-effort AFTER the commit: a failed blob delete
    # must not resurrect the user, and the DB is the source of truth.
    if blob_paths:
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
    return Response(status_code=204)


# ---------------------------------------------------------------------------
# Majors
# ---------------------------------------------------------------------------

@router.get("/majors")
def list_majors(
    session: Session = Depends(get_session),
    mod: User = Depends(get_admin_user),
):
    """All majors with how many courses each contains."""
    # Home-major courses plus courses shared into the major (course_majors).
    shared = select(CourseMajor.course_code).where(CourseMajor.major_id == Major.id)
    rows = session.exec(
        select(Major, func.count(Course.id))
        .join(
            Course,
            (Course.major_id == Major.id) | Course.code.in_(shared),
            isouter=True,
        )
        .group_by(Major.id)
        .order_by(Major.name)
    ).all()
    return [
        {"id": major.id, "name": major.name, "name_he": major.name_he, "name_ar": major.name_ar,
         "slug": major.slug, "course_count": count or 0}
        for major, count in rows
    ]


@router.post("/majors", status_code=201)
def create_major(
    payload: MajorCreate,
    session: Session = Depends(get_session),
    mod: User = Depends(get_admin_user),
):
    name = payload.name.strip()
    slug = slugify(name)
    clash = session.exec(
        select(Major).where((Major.name == name) | (Major.slug == slug))
    ).first()
    if clash:
        raise HTTPException(status_code=409, detail="A major with that name already exists.")
    major = Major(name=name, slug=slug)
    apply_translated_names(payload, major)
    session.add(major)
    session.commit()
    session.refresh(major)
    return major


@router.put("/majors/{major_id}")
def update_major(
    major_id: UUID,
    payload: MajorUpdate,
    session: Session = Depends(get_session),
    mod: User = Depends(get_admin_user),
):
    major = session.get(Major, major_id)
    if not major:
        raise HTTPException(status_code=404, detail="Major not found.")
    name = payload.name.strip()
    slug = slugify(name)
    clash = session.exec(
        select(Major).where(
            (Major.name == name) | (Major.slug == slug),
            Major.id != major_id,
        )
    ).first()
    if clash:
        raise HTTPException(status_code=409, detail="A major with that name already exists.")
    major.name = name
    major.slug = slug
    apply_translated_names(payload, major)
    session.add(major)
    session.commit()
    session.refresh(major)
    return major


@router.delete("/majors/{major_id}", status_code=204)
def delete_major(
    major_id: UUID,
    session: Session = Depends(get_session),
    mod: User = Depends(get_admin_user),
):
    major = session.get(Major, major_id)
    if not major:
        raise HTTPException(status_code=404, detail="Major not found.")
    try:
        session.delete(major)
        session.commit()
    except IntegrityError:
        session.rollback()
        raise HTTPException(
            status_code=409,
            detail="This major has courses or users and cannot be deleted.",
        )
    return Response(status_code=204)


# ---------------------------------------------------------------------------
# Lecturers
# ---------------------------------------------------------------------------

@router.get("/lecturers")
def list_lecturers(
    session: Session = Depends(get_session),
    mod: User = Depends(get_admin_user),
):
    """All lecturers with how many courses each is assigned to."""
    try:
        rows = session.exec(
            select(Lecturer, func.count(CourseLecturer.course_id))
            .join(CourseLecturer, CourseLecturer.lecturer_id == Lecturer.id, isouter=True)
            .group_by(Lecturer.id)
            .order_by(Lecturer.name)
        ).all()
        return [
            {"id": lec.id, "name": lec.name, "name_he": lec.name_he, "name_ar": lec.name_ar,
             "course_count": count or 0}
            for lec, count in rows
        ]
    except Exception as e:
        logger.exception(f"Error fetching lecturers: {e}")
        raise HTTPException(status_code=500, detail="We couldn't load the lecturers right now. Please try again.")


@router.post("/lecturers", status_code=201)
def create_lecturer(
    payload: LecturerCreate,
    session: Session = Depends(get_session),
    mod: User = Depends(get_admin_user),
):
    if session.exec(select(Lecturer).where(Lecturer.name == payload.name)).first():
        raise HTTPException(status_code=409, detail="A lecturer with that name already exists.")
    lecturer = Lecturer(name=payload.name)
    apply_translated_names(payload, lecturer)
    session.add(lecturer)
    session.commit()
    session.refresh(lecturer)
    return lecturer


@router.put("/lecturers/{lecturer_id}")
def update_lecturer(
    lecturer_id: UUID,
    payload: LecturerUpdate,
    session: Session = Depends(get_session),
    mod: User = Depends(get_admin_user),
):
    lecturer = session.get(Lecturer, lecturer_id)
    if not lecturer:
        raise HTTPException(status_code=404, detail="Lecturer not found.")
    clash = session.exec(
        select(Lecturer).where(Lecturer.name == payload.name, Lecturer.id != lecturer_id)
    ).first()
    if clash:
        raise HTTPException(status_code=409, detail="A lecturer with that name already exists.")
    lecturer.name = payload.name
    apply_translated_names(payload, lecturer)
    session.add(lecturer)
    session.commit()
    session.refresh(lecturer)
    return lecturer


@router.delete("/lecturers/{lecturer_id}", status_code=204)
def delete_lecturer(
    lecturer_id: UUID,
    session: Session = Depends(get_session),
    mod: User = Depends(get_admin_user),
):
    lecturer = session.get(Lecturer, lecturer_id)
    if not lecturer:
        raise HTTPException(status_code=404, detail="Lecturer not found.")

    # Remove junction rows first so the assignment FKs don't block the delete.
    for row in session.exec(
        select(CourseLecturer).where(CourseLecturer.lecturer_id == lecturer_id)
    ).all():
        session.delete(row)

    try:
        session.delete(lecturer)
        session.commit()
    except IntegrityError:
        session.rollback()
        raise HTTPException(
            status_code=409,
            detail="This lecturer is referenced by materials or requests and cannot be deleted.",
        )
    return Response(status_code=204)


# ---------------------------------------------------------------------------
# Lecturer <-> Course assignment (lecturer side)
# ---------------------------------------------------------------------------

@router.get("/lecturers/{lecturer_id}/courses")
def list_lecturer_courses(
    lecturer_id: UUID,
    session: Session = Depends(get_session),
    mod: User = Depends(get_admin_user),
):
    if not session.get(Lecturer, lecturer_id):
        raise HTTPException(status_code=404, detail="Lecturer not found.")
    return session.exec(
        select(Course)
        .join(CourseLecturer, CourseLecturer.course_id == Course.id)
        .where(CourseLecturer.lecturer_id == lecturer_id)
        .order_by(Course.name)
    ).all()


@router.post("/lecturers/{lecturer_id}/courses/{course_id}", status_code=201)
def assign_course(
    lecturer_id: UUID,
    course_id: UUID,
    session: Session = Depends(get_session),
    mod: User = Depends(get_admin_user),
):
    if not session.get(Lecturer, lecturer_id):
        raise HTTPException(status_code=404, detail="Lecturer not found.")
    if not session.get(Course, course_id):
        raise HTTPException(status_code=404, detail="Course not found.")
    if session.get(CourseLecturer, (course_id, lecturer_id)):
        return {"message": "Already assigned."}
    session.add(CourseLecturer(course_id=course_id, lecturer_id=lecturer_id))
    session.commit()
    return {"message": "Course assigned."}


@router.delete("/lecturers/{lecturer_id}/courses/{course_id}", status_code=204)
def unassign_course(
    lecturer_id: UUID,
    course_id: UUID,
    session: Session = Depends(get_session),
    mod: User = Depends(get_admin_user),
):
    row = session.get(CourseLecturer, (course_id, lecturer_id))
    if not row:
        raise HTTPException(status_code=404, detail="Assignment not found.")
    session.delete(row)
    session.commit()
    return Response(status_code=204)


# ---------------------------------------------------------------------------
# Courses (writes; reads live in catalog.py)
# ---------------------------------------------------------------------------

@router.post("/courses", status_code=201)
def create_course(
    payload: CourseCreate,
    session: Session = Depends(get_session),
    mod: User = Depends(get_admin_user),
):
    if not session.get(Major, payload.majorId):
        raise HTTPException(status_code=400, detail="Major not found.")
    if session.exec(select(Course).where(Course.code == payload.code)).first():
        raise HTTPException(status_code=409, detail="A course with that code already exists.")
    # Validate all lecturer IDs up-front.
    for lid in payload.lecturerIds:
        if not session.get(Lecturer, lid):
            raise HTTPException(status_code=400, detail=f"Lecturer {lid} not found.")
    course = Course(
        code=payload.code,
        name=payload.name,
        major_id=payload.majorId,
        year_id=payload.yearId,
        semester=payload.semester,
    )
    apply_translated_names(payload, course)
    session.add(course)
    session.flush()  # get course.id before inserting junction rows
    for lid in payload.lecturerIds:
        session.add(CourseLecturer(course_id=course.id, lecturer_id=lid))
    try:
        session.commit()
    except IntegrityError:
        session.rollback()
        raise HTTPException(status_code=409, detail="A course with that code already exists.")
    session.refresh(course)
    return course


@router.put("/courses/{course_id}")
def update_course(
    course_id: UUID,
    payload: CourseUpdate,
    session: Session = Depends(get_session),
    mod: User = Depends(get_admin_user),
):
    course = session.get(Course, course_id)
    if not course:
        raise HTTPException(status_code=404, detail="Course not found.")

    if payload.code is not None and payload.code != course.code:
        if session.exec(select(Course).where(Course.code == payload.code)).first():
            raise HTTPException(status_code=409, detail="A course with that code already exists.")
        course.code = payload.code
    if payload.name is not None:
        course.name = payload.name
    apply_translated_names(payload, course)
    if payload.majorId is not None:
        if not session.get(Major, payload.majorId):
            raise HTTPException(status_code=400, detail="Major not found.")
        course.major_id = payload.majorId
    if payload.yearId is not None:
        course.year_id = payload.yearId
    if payload.semester is not None:
        course.semester = payload.semester
    # Sync lecturer assignments when provided.
    if payload.lecturerIds is not None:
        for lid in payload.lecturerIds:
            if not session.get(Lecturer, lid):
                raise HTTPException(status_code=400, detail=f"Lecturer {lid} not found.")
        # Remove old assignments and insert new ones.
        for row in session.exec(
            select(CourseLecturer).where(CourseLecturer.course_id == course_id)
        ).all():
            session.delete(row)
        for lid in payload.lecturerIds:
            session.add(CourseLecturer(course_id=course_id, lecturer_id=lid))

    session.add(course)
    try:
        session.commit()
    except IntegrityError:
        session.rollback()
        raise HTTPException(status_code=409, detail="A course with that code already exists.")
    session.refresh(course)
    return course


@router.delete("/courses/{course_id}", status_code=204)
def delete_course(
    course_id: UUID,
    session: Session = Depends(get_session),
    mod: User = Depends(get_admin_user),
):
    course = session.get(Course, course_id)
    if not course:
        raise HTTPException(status_code=404, detail="Course not found.")

    # Remove junction rows first.
    for row in session.exec(
        select(CourseLecturer).where(CourseLecturer.course_id == course_id)
    ).all():
        session.delete(row)

    try:
        session.delete(course)
        session.commit()
    except IntegrityError:
        session.rollback()
        raise HTTPException(
            status_code=409,
            detail="This course has materials or requests and cannot be deleted.",
        )
    return Response(status_code=204)


@router.get("/courses/unstaffed")
def list_unstaffed_courses(
    session: Session = Depends(get_session),
    mod: User = Depends(get_admin_user),
):
    """Courses with no assigned lecturer. Students can't upload to these (the
    upload form requires a lecturer), so the admin UI flags them."""
    has_lecturer = select(CourseLecturer.course_id).where(CourseLecturer.course_id == Course.id).exists()
    rows = session.exec(
        select(Course).where(~has_lecturer).order_by(Course.year_id, Course.semester, Course.code)
    ).all()
    return [{"id": c.id, "code": c.code, "name": c.name, "name_he": c.name_he, "name_ar": c.name_ar,
             "major_id": c.major_id,
             "year_id": c.year_id, "semester": c.semester} for c in rows]


@router.get("/courses/{course_id}/lecturers")
def list_course_lecturers(
    course_id: UUID,
    session: Session = Depends(get_session),
    mod: User = Depends(get_admin_user),
):
    if not session.get(Course, course_id):
        raise HTTPException(status_code=404, detail="Course not found.")
    return session.exec(
        select(Lecturer)
        .join(CourseLecturer, CourseLecturer.lecturer_id == Lecturer.id)
        .where(CourseLecturer.course_id == course_id)
        .order_by(Lecturer.name)
    ).all()
