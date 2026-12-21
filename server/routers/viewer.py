from datetime import datetime, timezone
from uuid import UUID
from fastapi import APIRouter, HTTPException, Depends
from sqlmodel import Session, select, func
from sqlalchemy import update
from sqlalchemy.exc import IntegrityError
from database import get_session
from models import User, Material, MaterialChunk, UserNote, FileViewingSession, PointsTransaction, UserCourseActivity
from schemas import NotePayload, ViewerSessionStartPayload, ViewerHeartbeatPayload, ViewerSessionEndPayload
from utils.auth_utils import get_verified_user
from utils.upload_utils import is_image_path

router = APIRouter(tags=["Document Viewer & Study Tools"])

# The heartbeat fires every ~10 seconds, so 30s is a generous upper bound per beat.
MAX_HEARTBEAT_SECONDS = 30


def credited_active_seconds(current: int, to_add: int, started_at: datetime, now: datetime | None = None) -> int:
    """Active time after one heartbeat: the reported seconds, capped per beat
    and by the real time elapsed since the session started. Never decreases."""
    now = now or datetime.now(timezone.utc)
    if started_at.tzinfo is None:
        started_at = started_at.replace(tzinfo=timezone.utc)  # stored as naive UTC
    elapsed = max(int((now - started_at).total_seconds()), 0)
    proposed = current + min(max(to_add, 0), MAX_HEARTBEAT_SECONDS)
    return max(current, min(proposed, elapsed))

@router.get("/api/v1/me/notes")
def get_notes(
    fileId: UUID,  # Note the capital 'I' here to match Laith's query parameter!
    session: Session = Depends(get_session),
    current_user: User = Depends(get_verified_user)
):
    """Fetches the user's private scratchpad for a specific file."""
    statement = select(UserNote).where(UserNote.user_id == current_user.id, UserNote.file_id == fileId)
    note = session.exec(statement).first()
    
    # If they haven't written any notes yet, just return an empty string so the frontend doesn't crash
    if not note:
        return {"content": ""}
        
    return {"content": note.content}

@router.post("/api/v1/me/notes")
def save_notes(
    fileId: UUID, 
    payload: NotePayload,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_verified_user)
):
    """Saves the user's private scratchpad for a specific file."""
    statement = select(UserNote).where(UserNote.user_id == current_user.id, UserNote.file_id == fileId)
    note = session.exec(statement).first()
    
    if note:
        note.content = payload.content
        note.updated_at = datetime.now(timezone.utc)
    else:
        note = UserNote(user_id=current_user.id, file_id=fileId, content=payload.content)
        session.add(note)
        
    session.commit()
    return {"message": "Note saved successfully"}

@router.post("/api/v1/me/viewer/session-start")
def start_viewer_session(
    payload: ViewerSessionStartPayload,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_verified_user)
):
    """Starts a stopwatch when a user opens a specific material to read."""
    material = session.get(Material, payload.file_id)
    if not material:
        raise HTTPException(status_code=404, detail="Material not found")

    # Server-authoritative page count — never trust the client value. An image
    # is always a single page (without this it would fall back to 10 and could
    # never reach the completion threshold).
    if is_image_path(material.file_url):
        page_count = 1
    else:
        page_count = session.exec(
            select(func.max(MaterialChunk.page_number))
            .where(MaterialChunk.material_id == payload.file_id)
        ).first() or 10

    # Formula: Pages * 45 seconds * 0.60 effort threshold
    target_seconds = int(page_count * 45 * 0.60)

    view_session = FileViewingSession(
        user_id=current_user.id,
        file_id=material.id,
        course_id=material.course_id,
        total_pages=page_count,
        required_active_seconds=target_seconds
    )
    
    session.add(view_session)
    session.commit()
    session.refresh(view_session)
    
    return {"sessionId": view_session.id}

@router.post("/api/v1/me/viewer/heartbeat")
def viewer_heartbeat(
    payload: ViewerHeartbeatPayload,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_verified_user)
):
    """Adds time to the stopwatch and awards XP if they hit 85% completion."""
    
    # 1. Find the stopwatch session
    view_session = session.get(FileViewingSession, payload.session_id)
    if not view_session or view_session.user_id != current_user.id:
        raise HTTPException(status_code=404, detail="Viewing session not found")

    # If they already finished it earlier, don't do the math again
    if view_session.is_complete:
        return {"message": "Already complete", "score": 1.0, "isComplete": True}

    # 2. Add the time the frontend reports, clamped twice: at most 30s per beat,
    #    and never more in total than the wall-clock time since the session
    #    started. The per-beat cap alone let a script send beats back to back
    #    and "finish" any file in seconds for XP.
    view_session.active_seconds = credited_active_seconds(
        view_session.active_seconds,
        payload.active_seconds_to_add,
        view_session.started_at,
    )

    # 3. Calculate the score based on Laith's formula (Time x Pages)
    # Sanitize visited_pages: only count valid, in-range page numbers
    valid_pages = set(p for p in payload.visited_pages if 1 <= p <= view_session.total_pages)
    time_ratio = min(view_session.active_seconds / max(view_session.required_active_seconds, 1), 1.0)
    page_ratio = min(len(valid_pages) / max(view_session.total_pages, 1), 1.0)
    
    view_session.completion_score = time_ratio * page_ratio

    # 4. THE MAGIC MOMENT: Did they hit 85%?
    if view_session.completion_score >= 0.85:
        view_session.is_complete = True

        # Dedupe per user+file, NOT per session — a per-session source_id let users
        # farm +10 XP repeatedly by starting a fresh session on an already-read file.
        source_id = f"view_{current_user.id}_{view_session.file_id}"
        already_awarded = session.exec(
            select(PointsTransaction).where(PointsTransaction.source_id == source_id)
        ).first()

        if not already_awarded:
            # A. Write the receipt to the Ledger (+10 XP)
            reward = PointsTransaction(
                user_id=current_user.id,
                amount=10,
                action="file_completed",
                reason="Completed studying a file",
                source_id=source_id # Prevents cheating/double-awarding!
            )
            session.add(reward)

            # B. Update the fast User Cache
            session.exec(
                update(User).where(User.id == current_user.id)
                .values(total_points=User.total_points + 10)
            )

            # C. Update the Course Progress Bar Cache
            activity = session.get(UserCourseActivity, (current_user.id, view_session.course_id))
            if not activity:
                activity = UserCourseActivity(user_id=current_user.id, course_id=view_session.course_id)
                session.add(activity)

            activity.files_completed += 1
            if activity.status == "not_started":
                activity.status = "exploring"

    try:
        session.commit()
    except IntegrityError:
        session.rollback()
        # A concurrent heartbeat already committed the XP reward — return current state
        session.refresh(view_session)
        return {
            "message": "Heartbeat registered",
            "activeSeconds": view_session.active_seconds,
            "score": view_session.completion_score,
            "isComplete": view_session.is_complete,
        }

    return {
        "message": "Heartbeat registered",
        "activeSeconds": view_session.active_seconds,
        "score": view_session.completion_score,
        "isComplete": view_session.is_complete
    }

@router.post("/api/v1/me/viewer/session-end")
def end_viewer_session(
    payload: ViewerSessionEndPayload,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_verified_user)
):
    """Records when the reading session ended and returns its final stats.

    Idempotent: the client may send this more than once (unmount + page hide),
    so only the first call stamps ended_at.
    """
    view_session = session.get(FileViewingSession, payload.session_id)
    if not view_session or view_session.user_id != current_user.id:
        raise HTTPException(status_code=404, detail="Viewing session not found")

    if view_session.ended_at is None:
        # Conditional UPDATE so two overlapping calls can't both write: only
        # the one that still sees NULL sets the time; the other re-reads it.
        session.exec(
            update(FileViewingSession)
            .where(FileViewingSession.id == view_session.id, FileViewingSession.ended_at.is_(None))
            .values(ended_at=datetime.now(timezone.utc))
        )
        session.commit()
        session.refresh(view_session)

    return {
        "endedAt": view_session.ended_at,
        "message": "Session ended successfully",
        "activeSeconds": view_session.active_seconds,
        "score": view_session.completion_score,
        "isComplete": view_session.is_complete
    }
