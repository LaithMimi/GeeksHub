import os
import datetime
import logging
from uuid import UUID
from typing import List, Literal, Optional
from fastapi import APIRouter, BackgroundTasks, HTTPException, Depends, Query, Response
from fastapi.responses import StreamingResponse
from sqlmodel import Session, select, func
from sqlalchemy import update, or_
from database import get_session
from models import FileRequest, Course, Material, PointsTransaction, User, AuditLog, Lecturer, MaterialType, MaterialRequest
from schemas import AdminRejectPayload, AdminRequestUpdatePayload, BulkActionPayload, BulkRejectPayload
from utils.auth_utils import get_admin_user
from utils.shared import storage_client, BUCKET_NAME
from utils.notify import names_of, notify
from utils.embed_queue import find_embeddings_to_retry, requeue
from utils.sql_utils import sanitize_like
from utils.ai_utils import process_and_embed_pdf
from utils.pptx_utils import convert_pptx_to_pdf
from utils.upload_utils import media_type_for_path

router = APIRouter(tags=["Admin Moderation"])
logger = logging.getLogger("geekshub.admin")

# --- Setup ---
XP_UPLOAD_APPROVAL = 25
XP_REQUESTED_UPLOAD_BONUS = 25  # extra XP when an approved upload fulfills a student request

# ---------------------------------------------------------------------------
# GCS staging helpers (PRA-006)
# The approved file is COPIED to its final path first; the pending original is
# only deleted after the DB commit succeeds. If the commit fails we delete the
# copy instead, so storage and DB never disagree.
# ---------------------------------------------------------------------------

def _stage_approved_file(bucket, request: FileRequest, safe_course_name: str) -> str:
    """Writes the final blob (PPTX converted to PDF) without touching the source."""
    filename = request.file_url.split('/')[-1]
    if filename.lower().endswith('.pptx'):
        logger.info("approve: converting PPTX to PDF: %s", filename)
        pptx_bytes = bucket.blob(request.file_url).download_as_bytes()
        pdf_bytes = convert_pptx_to_pdf(pptx_bytes)
        final_gcs_path = f"{safe_course_name}/{filename[:-5]}.pdf"
        bucket.blob(final_gcs_path).upload_from_string(pdf_bytes, content_type='application/pdf')
    else:
        final_gcs_path = f"{safe_course_name}/{filename}"
        bucket.copy_blob(bucket.blob(request.file_url), bucket, final_gcs_path)
    return final_gcs_path


def _delete_blobs_quietly(bucket, paths: list[str], context: str) -> None:
    for path in paths:
        try:
            bucket.blob(path).delete()
        except Exception:
            logger.exception("%s: could not delete gs://%s/%s", context, BUCKET_NAME, path)


# --- Endpoints ---

# Moderation-queue paging. Pending is a work queue, so it reads oldest first;
# approved/rejected are history, so newest first.
QUEUE_DEFAULT_PAGE_SIZE = 25
QUEUE_MAX_PAGE_SIZE = 100
QUEUE_STATUSES = ("pending", "approved", "rejected")


def _admin_request_row(req, course, lecturer, uploader, material_type) -> dict:
    return {
        "id": req.id,
        "user_id": req.user_id,
        "uploader_name": uploader.name,
        "course_id": req.course_id,
        "course_name": course.name,
        "course_name_he": course.name_he,
        "course_name_ar": course.name_ar,
        "lecturer_id": req.lecturer_id,
        "lecturer_name": lecturer.name,
        "lecturer_name_he": lecturer.name_he,
        "lecturer_name_ar": lecturer.name_ar,
        "type": material_type.display_name,
        "type_id": req.type_id,
        "title": req.title,
        "academic_year": req.academic_year,
        "material_year": req.material_year,
        "status": req.status,
        "notes": req.notes,
        "admin_note": req.admin_note,
        "file_url": req.file_url,
        "created_at": req.created_at,
    }


@router.get("/api/v1/admin/requests")
def list_admin_requests(
    status: Optional[str] = Query(None),
    page: Optional[int] = Query(None, ge=1),
    limit: int = Query(QUEUE_DEFAULT_PAGE_SIZE, ge=1, le=QUEUE_MAX_PAGE_SIZE),
    search: Optional[str] = Query(None, max_length=200),
    order: Optional[Literal["asc", "desc"]] = Query(None),
    session: Session = Depends(get_session),
    admin: User = Depends(get_admin_user)
):
    """File requests with enriched names for the admin moderation UI.

    With `page`, returns one page: {data, total, page, limit}, filtered by
    `search` (title, uploader, type, course code/names and lecturer names in
    every language) and sorted by submission time. `order` defaults to oldest
    first for pending and newest first otherwise; id breaks ties so pages never
    repeat or skip rows.

    Without `page`, returns the legacy unpaged list, so a frontend that
    predates paging keeps working while the two deploy separately.
    """
    status_value = status.lower() if status else None
    if status_value and status_value not in QUEUE_STATUSES:
        raise HTTPException(status_code=422, detail="Unknown status.")

    statement = (
        select(FileRequest, Course, Lecturer, User, MaterialType)
        .join(Course, FileRequest.course_id == Course.id)
        .join(Lecturer, FileRequest.lecturer_id == Lecturer.id)
        .join(User, FileRequest.user_id == User.id)
        .join(MaterialType, FileRequest.type_id == MaterialType.id)
    )
    if status_value:
        statement = statement.where(FileRequest.status == status_value)

    if page is None:
        results = session.exec(statement).all()
        return [_admin_request_row(*row) for row in results]

    needle = (search or "").strip()
    if needle:
        pattern = f"%{sanitize_like(needle)}%"
        statement = statement.where(or_(*(
            column.ilike(pattern)
            for column in (
                FileRequest.title, User.name, MaterialType.display_name,
                Course.code, Course.name, Course.name_he, Course.name_ar,
                Lecturer.name, Lecturer.name_he, Lecturer.name_ar,
            )
        )))

    total = session.exec(select(func.count()).select_from(statement.subquery())).one()

    direction = order or ("asc" if status_value == "pending" else "desc")
    created = FileRequest.created_at.asc() if direction == "asc" else FileRequest.created_at.desc()
    rows = session.exec(
        statement.order_by(created, FileRequest.id)
        .offset((page - 1) * limit)
        .limit(limit)
    ).all()

    return {
        "data": [_admin_request_row(*row) for row in rows],
        "total": total,
        "page": page,
        "limit": limit,
    }

@router.post("/api/v1/admin/requests/{request_id}/approve")
def approve_file(
    request_id: UUID,
    background_tasks: BackgroundTasks,
    session: Session = Depends(get_session),
    admin: User = Depends(get_admin_user)
):
    request = session.get(FileRequest, request_id)
    if not request:
        raise HTTPException(status_code=404, detail="Request not found.")

    if request.status == "approved":
        raise HTTPException(status_code=409, detail="Request already approved.")

    course = session.get(Course, request.course_id)
    safe_course_name = course.name.replace(" ", "_")

    filename = request.file_url.split('/')[-1]
    source_path = request.file_url
    bucket = storage_client.bucket(BUCKET_NAME)

    try:
        final_gcs_path = _stage_approved_file(bucket, request, safe_course_name)
    except RuntimeError:
        logger.exception("approve: PPTX conversion failed for %s", request.id)
        raise HTTPException(status_code=500, detail="We couldn't process that presentation file. Please try uploading it again, or convert it to PDF first.")
    except Exception:
        logger.exception("approve: GCS staging failed for %s", request.id)
        raise HTTPException(status_code=500, detail="Cloud storage error.")

    new_material = Material(
        id=request.id,
        title=request.title, academic_year=request.academic_year, material_year=request.material_year, 
        course_id=request.course_id, lecturer_id=request.lecturer_id, type_id=request.type_id,
        uploader_id=request.user_id, notes=request.notes, file_url=final_gcs_path,
        embedding_status="pending",
        embedding_updated_at=datetime.datetime.now(datetime.timezone.utc),
    )
    session.add(new_material)

    reward = PointsTransaction(
        user_id=request.user_id,
        amount=XP_UPLOAD_APPROVAL,
        action="upload_approval",
        reason=f"File Approved: {request.title}",
        request_id=request.id
    )
    session.add(reward)

    session.exec(
        update(User).where(User.id == request.user_id)
        .values(total_points=User.total_points + XP_UPLOAD_APPROVAL)
    )

    # Bonus XP if this upload fulfills one or more open material requests for the course.
    # A request with type_id IS NULL ("any material") is matched by any upload type.
    open_requests = session.exec(
        select(MaterialRequest).where(
            MaterialRequest.course_id == request.course_id,
            MaterialRequest.status == "open",
            or_(MaterialRequest.type_id == request.type_id, MaterialRequest.type_id == None),  # noqa: E711
        )
    ).all()
    if open_requests:
        # The PointsTransaction (request_id, action) unique constraint keeps this idempotent.
        session.add(PointsTransaction(
            user_id=request.user_id,
            amount=XP_REQUESTED_UPLOAD_BONUS,
            action="requested_upload_bonus",
            reason=f"Fulfilled a file request: {request.title}",
            request_id=request.id,
        ))
        session.exec(
            update(User).where(User.id == request.user_id)
            .values(total_points=User.total_points + XP_REQUESTED_UPLOAD_BONUS)
        )
        fulfilled_at = datetime.datetime.now(datetime.timezone.utc)
        for mr in open_requests:
            mr.status = "fulfilled"
            mr.fulfilled_by_request_id = request.id
            mr.fulfilled_at = fulfilled_at
            session.add(mr)
            if mr.requested_by != request.user_id:
                requester = session.get(User, mr.requested_by)
                if requester:
                    notify(
                        session, background_tasks, requester, "request_fulfilled",
                        params={"course": names_of(course)},
                        link=f"/courses/{course.id}/files/{request.id}",
                    )

    request.status = "approved"

    audit = AuditLog(
        actor_id=admin.id,
        actor_name=admin.name,
        action="approve",
        target_type="file_request",
        target_ids=[str(request.id)],
        meta_data={"title": request.title, "filename": filename}
    )
    session.add(audit)

    uploader = session.get(User, request.user_id)
    if uploader:
        notify(
            session, background_tasks, uploader, "material_approved",
            params={"title": request.title},
            link=f"/courses/{request.course_id}/files/{request.id}",
        )

    try:
        session.commit()
    except Exception:
        session.rollback()
        _delete_blobs_quietly(bucket, [final_gcs_path], "approve rollback")
        logger.exception("approve: DB commit failed for %s", request_id)
        raise HTTPException(status_code=500, detail="Approval failed — nothing was changed. Please try again.")

    # Commit succeeded: now it's safe to remove the pending original.
    _delete_blobs_quietly(bucket, [source_path], "approve cleanup")

    # The new Material starts with embedding_status="pending"; the embedding
    # worker (embed_worker.py) picks it up, so the admin gets an instant response.

    return {"message": "File approved!"}

@router.get("/api/v1/admin/embeddings/status")
def embedding_status_summary(
    session: Session = Depends(get_session),
    admin: User = Depends(get_admin_user)
):
    """Counts of materials per embedding status, plus the most recent failures."""
    counts = dict(session.exec(
        select(Material.embedding_status, func.count()).group_by(Material.embedding_status)
    ).all())
    failures = session.exec(
        select(Material).where(Material.embedding_status == "failed")
        .order_by(Material.embedding_updated_at.desc()).limit(20)
    ).all()
    return {
        "counts": counts,
        "failed": [
            {"id": str(m.id), "title": m.title, "attempts": m.embedding_attempts,
             "error": m.embedding_error, "updated_at": m.embedding_updated_at}
            for m in failures
        ],
    }


@router.post("/api/v1/admin/embeddings/retry")
def retry_embeddings(
    session: Session = Depends(get_session),
    admin: User = Depends(get_admin_user)
):
    """Re-queues failed and stalled embedding jobs now, skipping the worker's
    automatic retry backoff (max 10 per call)."""
    batch = find_embeddings_to_retry(session, limit=BULK_APPROVE_LIMIT)
    return {"queued": requeue(session, batch)}


@router.post("/api/v1/admin/requests/{request_id}/reject")
def reject_request(
    request_id: UUID,
    payload: AdminRejectPayload,
    background_tasks: BackgroundTasks,
    session: Session = Depends(get_session),
    admin: User = Depends(get_admin_user)
):
    request = session.get(FileRequest, request_id)
    if not request:
        raise HTTPException(status_code=404, detail="Request not found.")

    # Only pending requests may be rejected. Rejecting an approved one would leave
    # its Material live in the catalog and the XP awarded while the request reads
    # "rejected" — an approved request must go through undo-approve first.
    if request.status != "pending":
        raise HTTPException(
            status_code=409,
            detail=f"Only pending requests can be rejected (current status: {request.status})."
        )

    # MOVE TO TRASH INSTEAD OF DELETING
    filename = request.file_url.split('/')[-1]
    trash_path = f"trash_bin/{filename}"
    
    try:
        bucket = storage_client.bucket(BUCKET_NAME)
        temp_blob = bucket.blob(request.file_url)
        bucket.rename_blob(temp_blob, trash_path)
        
        # Update the database so it knows the new location!
        request.file_url = trash_path 
    except Exception as e:
        logger.exception(f"GCS Move to trash failed: {e}")
    request.status = "rejected" 
    if payload and payload.note:
        request.admin_note = payload.note
        
    audit = AuditLog(
        actor_id=admin.id,
        actor_name=admin.name,
        action="reject",
        target_type="file_request",
        target_ids=[str(request.id)],
        meta_data={"title": request.title, "filename": filename, "reason": payload.note if payload and payload.note else ""}
    )
    session.add(audit)

    uploader = session.get(User, request.user_id)
    if uploader:
        notify(
            session, background_tasks, uploader, "material_rejected",
            params={"title": request.title, "reason": payload.note if payload and payload.note else ""},
            link="/uploads",
        )

    session.commit()
    return {"message": "Request rejected and moved to trash for 3 days."}

@router.patch("/api/v1/admin/requests/{request_id}")
def rename_request(
    request_id: UUID,
    payload: AdminRequestUpdatePayload,
    session: Session = Depends(get_session),
    admin: User = Depends(get_admin_user)
):
    """Renames (edits the title of) a user-uploaded file request.

    If the request has already been approved, the linked catalog Material is
    kept in sync so the new title shows everywhere the file appears.
    """
    request = session.get(FileRequest, request_id)
    if not request:
        raise HTTPException(status_code=404, detail="Request not found.")

    old_title = request.title
    new_title = payload.title
    if new_title == old_title:
        return {"id": str(request.id), "title": request.title}

    request.title = new_title

    # Material.id == FileRequest.id (set explicitly at approval time). If this
    # request was already approved, keep the published catalog entry in sync.
    material = session.get(Material, request.id)
    if material:
        material.title = new_title

    audit = AuditLog(
        actor_id=admin.id,
        actor_name=admin.name,
        action="rename",
        target_type="file_request",
        target_ids=[str(request.id)],
        meta_data={"from": old_title, "to": new_title}
    )
    session.add(audit)

    session.commit()
    return {"id": str(request.id), "title": request.title}

# Gemini 1.5 free-tier limit: 15 RPM. We embed 1 API call per file,
# so capping at 10 files/minute gives a comfortable safety buffer.
BULK_APPROVE_LIMIT = 10
BULK_REJECT_LIMIT = 10

@router.post("/api/v1/admin/requests/bulk-approve")
def bulk_approve_requests(
    payload: BulkActionPayload,
    response: Response,
    background_tasks: BackgroundTasks,
    session: Session = Depends(get_session),
    admin: User = Depends(get_admin_user)
):
    """Approves up to 10 files at once (Gemini 1.5 free-tier: 15 RPM).
    
    If you have more files to approve, wait 60 seconds and submit the next batch.
    The response includes a 'Retry-After: 60' header as a hint to the frontend.
    """
    # --- Hard cap: reject batches larger than BULK_APPROVE_LIMIT ---
    if len(payload.request_ids) > BULK_APPROVE_LIMIT:
        raise HTTPException(
            status_code=422,
            detail=(
                f"Bulk approval is limited to {BULK_APPROVE_LIMIT} files at a time "
                f"to stay within Gemini's 15 RPM free-tier limit. "
                f"You sent {len(payload.request_ids)} IDs. "
                f"Please split your selection into batches of {BULK_APPROVE_LIMIT} "
                f"and wait 60 seconds between submissions."
            )
        )

    approved_count = 0
    bucket = storage_client.bucket(BUCKET_NAME)
    staged_paths: list[str] = []   # new blobs written this request
    source_paths: list[str] = []   # pending originals, deleted only after commit

    # Bulk-fetch all requested records upfront — avoids N+1 round-trips
    all_requests = session.exec(
        select(FileRequest).where(FileRequest.id.in_(payload.request_ids))
    ).all()
    pending_requests = [r for r in all_requests if r.status == "pending"]

    course_ids = {r.course_id for r in pending_requests}
    courses = {
        c.id: c for c in session.exec(select(Course).where(Course.id.in_(course_ids))).all()
    }

    for request in pending_requests:
        course = courses.get(request.course_id)
        if not course:
            continue
        safe_course_name = course.name.replace(" ", "_")

        # STAGE FILE IN GOOGLE CLOUD STORAGE (copy / convert; source kept until commit)
        try:
            final_gcs_path = _stage_approved_file(bucket, request, safe_course_name)
        except Exception:
            logger.exception("bulk-approve: GCS staging failed for %s", request.id)
            # Skip — don't award XP for a broken file.
            continue
        staged_paths.append(final_gcs_path)
        source_paths.append(request.file_url)

        # CREATE THE OFFICIAL CATALOG ENTRY
        new_material = Material(
            id=request.id,
            title=request.title, academic_year=request.academic_year, material_year=request.material_year,
            course_id=request.course_id, lecturer_id=request.lecturer_id, type_id=request.type_id,
            uploader_id=request.user_id, notes=request.notes, file_url=final_gcs_path,
            embedding_status="pending",
            embedding_updated_at=datetime.datetime.now(datetime.timezone.utc),
        )
        session.add(new_material)
        
        # AWARD GAMIFICATION XP
        reward = PointsTransaction(
            user_id=request.user_id,
            amount=XP_UPLOAD_APPROVAL, 
            action="upload_approval",
            reason=f"File Approved: {request.title}",
            request_id=request.id
        )
        session.add(reward)

        # UPDATE THE USER'S TOTAL POINTS
        session.exec(
            update(User).where(User.id == request.user_id)
            .values(total_points=User.total_points + XP_UPLOAD_APPROVAL)
        )
        
        request.status = "approved"
        approved_count += 1
        
    if approved_count > 0:
        audit = AuditLog(
            actor_id=admin.id,
            actor_name=admin.name,
            action="bulk_approve",
            target_type="file_request",
            target_ids=[str(req_id) for req_id in payload.request_ids],
            meta_data={"count": approved_count}
        )
        session.add(audit)

    try:
        session.commit()
    except Exception:
        session.rollback()
        _delete_blobs_quietly(bucket, staged_paths, "bulk-approve rollback")
        logger.exception("bulk-approve: DB commit failed")
        raise HTTPException(status_code=500, detail="Bulk approval failed — nothing was changed. Please try again.")

    _delete_blobs_quietly(bucket, source_paths, "bulk-approve cleanup")

    # New Materials start embedding_status="pending"; the embedding worker
    # processes them one at a time, which keeps Gemini under its RPM limit.

    # Tell the frontend: "if you have more files, wait 60 s before the next batch"
    response.headers["Retry-After"] = "60"

    return {"message": f"Successfully approved {approved_count} files!"}

@router.post("/api/v1/admin/requests/bulk-reject")
def bulk_reject_requests(
    payload: BulkRejectPayload,
    session: Session = Depends(get_session),
    admin: User = Depends(get_admin_user)
):
    if len(payload.request_ids) > BULK_REJECT_LIMIT:
        raise HTTPException(
            status_code=422,
            detail=f"Bulk reject is limited to {BULK_REJECT_LIMIT} files at a time. You sent {len(payload.request_ids)} IDs."
        )

    rejected_count = 0
    bucket = storage_client.bucket(BUCKET_NAME)

    # Bulk-fetch all requested records upfront — avoids N+1 round-trips
    all_requests = session.exec(
        select(FileRequest).where(FileRequest.id.in_(payload.request_ids))
    ).all()

    for request in [r for r in all_requests if r.status == "pending"]:
            
        filename = request.file_url.split('/')[-1]
        trash_path = f"trash_bin/{filename}"
        
        try:
            temp_blob = bucket.blob(request.file_url)
            bucket.rename_blob(temp_blob, trash_path)
            request.file_url = trash_path
        except Exception as e:
            logger.exception(f"GCS Move failed for {request.id}: {e}")
        request.status = "rejected"
        if payload.reason:
            request.admin_note = payload.reason
            
        rejected_count += 1
        
    if rejected_count > 0:
        audit = AuditLog(
            actor_id=admin.id,
            actor_name=admin.name,
            action="bulk_reject",
            target_type="file_request",
            target_ids=[str(req_id) for req_id in payload.request_ids],
            meta_data={"count": rejected_count, "reason": payload.reason if payload.reason else ""}
        )
        session.add(audit)

    session.commit()
    return {"message": f"Successfully rejected and trashed {rejected_count} files."}

@router.post("/api/v1/admin/requests/{request_id}/undo-approve")
def undo_approve(
    request_id: UUID,
    session: Session = Depends(get_session),
    admin: User = Depends(get_admin_user)
):
    """Reverses an approval: revokes XP, removes Material, sets back to PENDING."""
    request = session.get(FileRequest, request_id)
    if not request:
        raise HTTPException(status_code=404, detail="Request not found.")
        
    if request.status != "approved":
        raise HTTPException(status_code=400, detail="Only approved requests can be undone.")

    # 1. Revoke ALL XP awarded for this request — both the approval XP and any
    # requested-upload bonus (a single .first() here used to leave the bonus behind).
    xp_transactions = session.exec(
        select(PointsTransaction).where(PointsTransaction.request_id == request.id)
    ).all()
    for xp_transaction in xp_transactions:
        session.exec(
            update(User).where(User.id == xp_transaction.user_id)
            .values(total_points=User.total_points - xp_transaction.amount)
        )
        session.delete(xp_transaction)

    # 2. Re-open any material requests this approval had fulfilled
    fulfilled_requests = session.exec(
        select(MaterialRequest).where(MaterialRequest.fulfilled_by_request_id == request.id)
    ).all()
    for mr in fulfilled_requests:
        mr.status = "open"
        mr.fulfilled_by_request_id = None
        mr.fulfilled_at = None
        session.add(mr)

    # 3. Find and delete the published Material from the catalog
    # Material.id == FileRequest.id (set explicitly at approval time)
    material = session.get(Material, request.id)
    if material:
        # Move the file back to pending_uploads/ so preview and re-approval work.
        # For PPTX uploads the approved blob is the converted PDF, so request.file_url
        # must follow the blob to its new pending path.
        pending_path = f"pending_uploads/{material.file_url.split('/')[-1]}"
        try:
            bucket = storage_client.bucket(BUCKET_NAME)
            bucket.rename_blob(bucket.blob(material.file_url), pending_path)
            request.file_url = pending_path
        except Exception as e:
            logger.exception(f"GCS move back to pending failed: {e}")
        session.delete(material)

    # 4. Change status back to PENDING
    request.status = "pending"

    audit = AuditLog(
        actor_id=admin.id,
        actor_name=admin.name,
        action="undo_approve",
        target_type="file_request",
        target_ids=[str(request.id)],
        meta_data={"title": request.title}
    )
    session.add(audit)
    
    session.commit()
    return {"message": "Approval undone. File is back in pending queue and XP revoked."}

@router.post("/api/v1/admin/requests/{request_id}/undo-reject")
def undo_reject(
    request_id: UUID,
    session: Session = Depends(get_session),
    admin: User = Depends(get_admin_user)
):
    request = session.get(FileRequest, request_id)
    if not request or request.status != "rejected":
        raise HTTPException(status_code=404, detail="Rejected request not found.")

    # RESCUE FROM TRASH
    filename = request.file_url.split('/')[-1]
    pending_path = f"pending_uploads/{filename}"
    
    try:
        bucket = storage_client.bucket(BUCKET_NAME)
        trash_blob = bucket.blob(request.file_url)
        bucket.rename_blob(trash_blob, pending_path)
        
        # Update the database back to the pending location
        request.file_url = pending_path 
    except Exception as e:
        logger.exception(f"GCS Rescue failed: {e}")  # Flip the status and clear the rejection note
    request.status = "pending"
    request.admin_note = None 

    audit = AuditLog(
        actor_id=admin.id,
        actor_name=admin.name,
        action="undo_reject",
        target_type="file_request",
        target_ids=[str(request.id)],
        meta_data={"title": request.title}
    )
    session.add(audit)

    session.commit()
    
    return {"message": "Rejection undone. File rescued from trash and back in pending queue."}

# NOTE: Lecturer ↔ course assignment now lives on the admin Lecturers/Courses
# pages, backed by the /api/v1/moderator/* endpoints (admins pass the moderator
# guard). The former /api/v1/admin/courses/{id}/lecturers endpoints were retired
# along with the Catalog page.

def _iso_utc(ts: datetime.datetime) -> str:
    """ISO string that always carries UTC: the DB columns are timezone-naive UTC,
    and a bare timestamp would be read as local time by the browser."""
    if ts.tzinfo is None:
        ts = ts.replace(tzinfo=datetime.timezone.utc)
    return ts.isoformat()


@router.get("/api/v1/admin/requests/stats")
def get_request_stats(
    session: Session = Depends(get_session),
    admin: User = Depends(get_admin_user)
):
    """Returns top-level metrics for the Admin dashboard."""
    # Count how many requests are currently pending
    statement = select(func.count(FileRequest.id)).where(FileRequest.status == "pending")
    pending_count = session.exec(statement).one()
    # How long the queue's oldest item has waited, for the moderator's "needs attention" view.
    oldest_pending_at = session.exec(
        select(func.min(FileRequest.created_at)).where(FileRequest.status == "pending")
    ).one()
    
    today_start = datetime.datetime.now(datetime.timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0)
    
    approved_count_today = session.exec(
        select(func.count(AuditLog.id)).where(
            AuditLog.timestamp >= today_start,
            AuditLog.action.in_(("approve", "bulk_approve"))
        )
    ).one()
    
    rejected_count_today = session.exec(
        select(func.count(AuditLog.id)).where(
            AuditLog.timestamp >= today_start,
            AuditLog.action.in_(("reject", "bulk_reject"))
        )
    ).one()
    
    return {
        "pending": pending_count,
        "approvedToday": approved_count_today, 
        "rejectedToday": rejected_count_today,
        "oldestPendingAt": _iso_utc(oldest_pending_at) if oldest_pending_at else None,
    }

AUDIT_DEFAULT_PAGE_SIZE = 25
AUDIT_MAX_PAGE_SIZE = 100
# Free-text audit search: the actor plus every name we snapshot into meta_data.
AUDIT_SEARCH_META_KEYS = ("targetName", "title", "from", "to", "courseName", "lecturerName", "filename")


def _audit_row(log: AuditLog) -> dict:
    meta = log.meta_data or {}
    # Derive the best human-readable target name from whatever we stored
    target_name = (
        meta.get("targetName")
        or meta.get("title")
        or meta.get("to")  # rename: new title
        or (f"{len(log.target_ids)} items" if len(log.target_ids) > 1 else None)
        or None
    )
    return {
        "id": str(log.id),
        "timestamp": _iso_utc(log.timestamp),
        "actorId": str(log.actor_id) if log.actor_id else None,
        "actorName": log.actor_name,
        "action": log.action,
        "targetType": log.target_type,
        "targetIds": log.target_ids,
        "metaData": {
            "targetName": target_name,
            "courseName": meta.get("courseName"),
            "lecturerName": meta.get("lecturerName"),
            "reason": meta.get("reason"),
            "note": meta.get("note"),
            "pointsAwarded": meta.get("pointsAwarded"),
            "from": meta.get("from"),
            "to": meta.get("to"),
            "filename": meta.get("filename"),
        },
    }


@router.get("/api/v1/admin/audit-logs")
def list_audit_logs(
    action: Optional[str] = Query(None, max_length=50),
    actorId: Optional[UUID] = Query(None),
    page: Optional[int] = Query(None, ge=1),
    limit: Optional[int] = Query(None, ge=1, le=200),
    search: Optional[str] = Query(None, max_length=200),
    session: Session = Depends(get_session),
    admin: User = Depends(get_admin_user)
):
    """Audit log entries with human-readable names, newest first.

    With `page`, returns one page: {data, total, page, limit} (limit defaults
    to 25, at most 100), optionally narrowed by `search` over the actor's name
    and the target names stored with each entry. id breaks timestamp ties so
    pages never repeat or skip rows.

    Without `page`, returns the latest `limit` entries (default 100) as a bare
    list: the moderator dashboard's recent-activity card uses it, and an older
    frontend keeps working while the two deploy separately.
    """
    statement = select(AuditLog)
    if action:
        statement = statement.where(AuditLog.action == action)
    if actorId:
        statement = statement.where(AuditLog.actor_id == actorId)

    newest_first = (AuditLog.timestamp.desc(), AuditLog.id)

    if page is None:
        logs = session.exec(statement.order_by(*newest_first).limit(limit or 100)).all()
        return [_audit_row(log) for log in logs]

    page_size = limit or AUDIT_DEFAULT_PAGE_SIZE
    if page_size > AUDIT_MAX_PAGE_SIZE:
        raise HTTPException(status_code=422, detail=f"limit must be at most {AUDIT_MAX_PAGE_SIZE}.")

    needle = (search or "").strip()
    if needle:
        pattern = f"%{sanitize_like(needle)}%"
        statement = statement.where(or_(
            AuditLog.actor_name.ilike(pattern),
            *(AuditLog.meta_data[key].as_string().ilike(pattern) for key in AUDIT_SEARCH_META_KEYS),
        ))

    total = session.exec(select(func.count()).select_from(statement.subquery())).one()
    logs = session.exec(
        statement.order_by(*newest_first).offset((page - 1) * page_size).limit(page_size)
    ).all()

    return {
        "data": [_audit_row(log) for log in logs],
        "total": total,
        "page": page,
        "limit": page_size,
    }

@router.get("/api/v1/admin/requests/{request_id}/url")
def get_admin_request_preview_url(
    request_id: UUID,
    session: Session = Depends(get_session),
    admin: User = Depends(get_admin_user) # Security: Admins only!
):
    """Generates a secure, 1-hour signed URL for admins to preview pending files."""
    request = session.get(FileRequest, request_id)
    if not request:
        raise HTTPException(status_code=404, detail="Request not found.")

    try:
        bucket = storage_client.bucket(BUCKET_NAME)
        blob = bucket.blob(request.file_url) 
        
        # Generate the self-destructing link
        download_url = blob.generate_signed_url(
            version="v4",
            expiration=datetime.timedelta(hours=1),
            method="GET",
        )
        
        return {"url": download_url}
        
    except Exception as e:
        logger.exception(f"GCS Admin Preview Error: {e}")
        raise HTTPException(status_code=500, detail="Failed to generate secure preview link.")

@router.get("/api/v1/admin/requests/{request_id}/preview")
def proxy_admin_request_preview(
    request_id: UUID,
    session: Session = Depends(get_session),
    admin: User = Depends(get_admin_user),
):
    request = session.get(FileRequest, request_id)
    if not request:
        raise HTTPException(status_code=404, detail="Request not found.")
    try:
        blob = storage_client.bucket(BUCKET_NAME).blob(request.file_url)
        def iter_blob():
            with blob.open("rb") as f:
                while chunk := f.read(256 * 1024):  # 256 KB chunks
                    yield chunk
        return StreamingResponse(iter_blob(), media_type=media_type_for_path(request.file_url))
    except Exception as e:
        logger.exception(f"GCS Admin Preview Proxy Error: {e}")
        raise HTTPException(status_code=500, detail="Failed to fetch preview.")