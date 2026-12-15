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

A claim is a lease, identified by the attempt number it set. While a job runs,
the worker renews the lease every EMBED_LEASE_RENEW_EVERY, so a long job never
looks stalled to another worker. The final status write only lands if the row
is still "processing" under that same attempt: a worker that lost its lease
(its row was re-queued or re-claimed) records nothing.
"""
import datetime
import logging
import threading
from uuid import UUID

from sqlalchemy import and_, delete, or_, update
from sqlmodel import Session, select

from database import engine
from models import Material, MaterialChunk
from utils.ai_utils import process_and_embed_pdf
from utils.shared import BUCKET_NAME, storage_client

logger = logging.getLogger("geekshub.embed")

EMBED_MAX_ATTEMPTS = 5
EMBED_STALE_AFTER = datetime.timedelta(minutes=15)
EMBED_RETRY_BACKOFF = datetime.timedelta(minutes=10)
# Well inside EMBED_STALE_AFTER, so several renewals can fail before a live
# job could be mistaken for a stalled one.
EMBED_LEASE_RENEW_EVERY = datetime.timedelta(minutes=1)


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


def claim_next_job(session: Session) -> tuple[str, str, int] | None:
    """Atomically marks the oldest claimable material as processing.

    Returns (material_id, gcs_path, attempt), or None when the queue is empty.
    `attempt` identifies this claim (the lease) for renewals and the final write.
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
    return str(material.id), material.file_url, material.embedding_attempts


def _held_by(material_uuid: UUID, attempt: int):
    """WHERE clause: the row is still processing under this claim."""
    return and_(Material.id == material_uuid,
                Material.embedding_status == "processing",
                Material.embedding_attempts == attempt)


def renew_lease(session: Session, material_id: str, attempt: int) -> bool:
    """Pushes the claim's stale deadline forward. False if the claim was lost."""
    result = session.exec(
        update(Material).where(_held_by(UUID(material_id), attempt))
        .values(embedding_updated_at=_now())
    )
    session.commit()
    return result.rowcount == 1


class _LeaseKeeper:
    """Renews a claim from a background thread (with its own Session) while the
    job runs on the caller's thread."""

    def __init__(self, material_id: str, attempt: int):
        self._material_id = material_id
        self._attempt = attempt
        self._stop = threading.Event()
        self._thread = threading.Thread(target=self._run, daemon=True,
                                        name=f"embed-lease-{material_id}")

    def _run(self) -> None:
        interval = EMBED_LEASE_RENEW_EVERY.total_seconds()
        while not self._stop.wait(interval):
            try:
                with Session(engine) as lease_session:
                    if not renew_lease(lease_session, self._material_id, self._attempt):
                        logger.warning("embed: lost the claim on %s; stopping renewals",
                                       self._material_id)
                        return
            except Exception:
                # Transient DB error: try again next interval; the stale window
                # leaves room for several misses.
                logger.exception("embed: lease renewal failed for %s", self._material_id)

    def __enter__(self):
        self._thread.start()
        return self

    def __exit__(self, *exc):
        self._stop.set()
        self._thread.join()
        return False


def run_job(session: Session, material_id: str, gcs_path: str, attempt: int) -> None:
    """Embeds one claimed material and records the outcome on it."""
    material_uuid = UUID(material_id)
    with _LeaseKeeper(material_id, attempt):
        status, error = _embed(session, material_uuid, material_id, gcs_path)

    # A plain UPDATE fenced by the claim, not an ORM flush: the row may have
    # been deleted (e.g. undo-approve), re-queued by an admin, or re-claimed
    # after a lost lease while we worked. Then there is nothing to record.
    result = session.exec(
        update(Material).where(_held_by(material_uuid, attempt)).values(
            embedding_status=status, embedding_error=error, embedding_updated_at=_now(),
        )
    )
    session.commit()
    if result.rowcount == 0:
        logger.warning("embed: %s no longer held by attempt %s (deleted, re-queued or "
                       "re-claimed); outcome %r not recorded", material_id, attempt, status)


def _embed(session: Session, material_uuid: UUID, material_id: str,
           gcs_path: str) -> tuple[str, str | None]:
    """Does the embedding work. Returns (status, error) for the final write."""
    try:
        file_bytes = storage_client.bucket(BUCKET_NAME).blob(gcs_path).download_as_bytes()
        # Retries must not duplicate chunks from an earlier partial/complete run.
        session.exec(delete(MaterialChunk).where(MaterialChunk.material_id == material_uuid))
        chunk_count = process_and_embed_pdf(file_bytes, material_id, session)
        logger.info("embed: %s finished (%s chunks)", material_id, chunk_count or 0)
        return ("done" if chunk_count else "empty"), None
    except Exception as e:
        session.rollback()
        logger.exception("embed: %s failed", material_id)
        return "failed", f"{type(e).__name__}: {e}"[:500]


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


def requeue(session: Session, materials: list[Material]) -> int:
    """Marks materials pending so the worker picks them up on its next poll.

    Each row changes only if it is still exactly as it was read (status,
    attempt and timestamp): a job a worker claimed or renewed in between is
    left alone rather than handed to a second worker. Returns how many rows
    were re-queued.
    """
    now = _now()
    requeued = 0
    for m in materials:
        last_touched = (Material.embedding_updated_at.is_(None)
                        if m.embedding_updated_at is None
                        else Material.embedding_updated_at == m.embedding_updated_at)
        result = session.exec(
            update(Material).where(
                Material.id == m.id,
                Material.embedding_status == m.embedding_status,
                Material.embedding_attempts == m.embedding_attempts,
                last_touched,
            ).values(embedding_status="pending", embedding_updated_at=now)
        )
        requeued += result.rowcount
    session.commit()
    return requeued
