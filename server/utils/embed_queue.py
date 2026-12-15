"""RAG embedding job queue, stored on the materials table (PRA-009).

The API only ever writes `embedding_status = "pending"` (a new Material starts
that way). The separate worker process (embed_worker.py) claims jobs here and
runs them, so PDF rendering, OCR and Gemini calls never compete with web
traffic for the API's CPU and memory.

Status flow: pending -> processing -> done | empty | failed.

A job is claimable when it is:
  - pending                                    (new, or re-queued by an admin)
  - processing, untouched for EMBED_STALE_AFTER (the worker died mid-job)
  - failed, untouched for EMBED_RETRY_BACKOFF   (transient Gemini/GCS error)
and has fewer than EMBED_MAX_ATTEMPTS attempts. Claiming uses
SELECT ... FOR UPDATE SKIP LOCKED, so running several workers is safe.
"""
import datetime
import logging
from uuid import UUID

from sqlalchemy import and_, delete, or_, update
from sqlmodel import Session, select

from models import Material, MaterialChunk
from utils.ai_utils import process_and_embed_pdf
from utils.shared import BUCKET_NAME, storage_client

logger = logging.getLogger("geekshub.embed")

EMBED_MAX_ATTEMPTS = 5
EMBED_STALE_AFTER = datetime.timedelta(minutes=15)
EMBED_RETRY_BACKOFF = datetime.timedelta(minutes=10)


def _now() -> datetime.datetime:
    return datetime.datetime.now(datetime.timezone.utc)


def _claimable_filter(now: datetime.datetime):
    def untouched_since(cutoff):
        return or_(Material.embedding_updated_at == None,  # noqa: E711
                   Material.embedding_updated_at < cutoff)

    return and_(
        Material.embedding_attempts < EMBED_MAX_ATTEMPTS,
        or_(
            Material.embedding_status == "pending",
            and_(Material.embedding_status == "processing",
                 untouched_since(now - EMBED_STALE_AFTER)),
            and_(Material.embedding_status == "failed",
                 untouched_since(now - EMBED_RETRY_BACKOFF)),
        ),
    )


def claim_next_job(session: Session) -> tuple[str, str] | None:
    """Atomically marks the oldest claimable material as processing.

    Returns (material_id, gcs_path), or None when the queue is empty.
    """
    now = _now()
    material = session.exec(
        select(Material)
        .where(_claimable_filter(now))
        .order_by(Material.created_at)
        .limit(1)
        .with_for_update(skip_locked=True)
    ).first()
    if material is None:
        session.rollback()  # release the (empty) transaction
        return None
    material.embedding_status = "processing"
    material.embedding_attempts = (material.embedding_attempts or 0) + 1
    material.embedding_updated_at = now
    material.embedding_error = None
    session.add(material)
    session.commit()
    return str(material.id), material.file_url


def run_job(session: Session, material_id: str, gcs_path: str) -> None:
    """Embeds one claimed material and records the outcome on it."""
    material_uuid = UUID(material_id)
    try:
        file_bytes = storage_client.bucket(BUCKET_NAME).blob(gcs_path).download_as_bytes()
        # Retries must not duplicate chunks from an earlier partial/complete run.
        session.exec(delete(MaterialChunk).where(MaterialChunk.material_id == material_uuid))
        chunk_count = process_and_embed_pdf(file_bytes, material_id, session)
        status, error = ("done" if chunk_count else "empty"), None
        logger.info("embed: %s finished (%s chunks)", material_id, chunk_count or 0)
    except Exception as e:
        session.rollback()
        status, error = "failed", f"{type(e).__name__}: {e}"[:500]
        logger.exception("embed: %s failed", material_id)

    # A plain UPDATE, not an ORM flush: the row may have been deleted (e.g.
    # undo-approve) while we worked, and then there is simply nothing to record.
    result = session.exec(
        update(Material).where(Material.id == material_uuid).values(
            embedding_status=status, embedding_error=error, embedding_updated_at=_now(),
        )
    )
    session.commit()
    if result.rowcount == 0:
        logger.warning("embed: material %s was deleted mid-job", material_id)


def process_next_job(session: Session) -> bool:
    """Claims and runs one job. Returns False when there was nothing to do."""
    job = claim_next_job(session)
    if job is None:
        return False
    run_job(session, *job)
    return True


def find_embeddings_to_retry(session: Session, limit: int = 10) -> list[Material]:
    """Failed jobs, plus pending/processing jobs that stalled, oldest first.
    Ignores the retry backoff: this is what an admin's manual retry targets."""
    stale_before = _now() - EMBED_STALE_AFTER
    return list(session.exec(
        select(Material).where(
            Material.embedding_attempts < EMBED_MAX_ATTEMPTS,
            or_(
                Material.embedding_status == "failed",
                and_(
                    Material.embedding_status.in_(["pending", "processing"]),
                    or_(Material.embedding_updated_at == None,  # noqa: E711
                        Material.embedding_updated_at < stale_before),
                ),
            ),
        ).order_by(Material.created_at).limit(limit)
    ).all())


def requeue(session: Session, materials: list[Material]) -> None:
    """Marks materials pending so the worker picks them up on its next poll."""
    now = _now()
    for m in materials:
        m.embedding_status = "pending"
        m.embedding_updated_at = now
        session.add(m)
    session.commit()
