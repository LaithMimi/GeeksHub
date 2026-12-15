"""Embedding job queue + worker (utils/embed_queue.py, embed_worker.py).

GCS is a MagicMock (conftest); process_and_embed_pdf is stubbed so no Gemini
call is ever made. Claiming runs for real against Postgres, including
FOR UPDATE SKIP LOCKED.
"""
import datetime
import threading
from uuid import uuid4

import pytest
from sqlmodel import Session

import database
import embed_worker
import utils.embed_queue as q
from models import Material, MaterialChunk

NOW = datetime.datetime.now(datetime.timezone.utc)


def _material(db, seed, *, status="pending", attempts=0, updated_ago=None,
              created_ago=datetime.timedelta(0), title="Midterm"):
    m = Material(
        title=title, academic_year=1, material_year=2025,
        course_id=seed.course_id, lecturer_id=seed.lecturer_id,
        type_id=seed.type_id, uploader_id=seed.student_a_id,
        file_url=f"Intro_to_SE/{uuid4().hex}.pdf",
        created_at=NOW - created_ago,
        embedding_status=status, embedding_attempts=attempts,
        embedding_updated_at=None if updated_ago is None else NOW - updated_ago,
    )
    db.add(m); db.commit(); db.refresh(m)
    return m


@pytest.fixture()
def embed_ok(monkeypatch):
    """Stub the embedder: records calls and writes one real chunk."""
    calls = []

    def fake(file_bytes, material_id, session):
        calls.append(material_id)
        session.add(MaterialChunk(material_id=material_id, content="chunk",
                                  embedding=[0.0] * 1536, page_number=1))
        session.commit()
        return 1

    monkeypatch.setattr(q, "process_and_embed_pdf", fake)
    return calls


# --- claiming -------------------------------------------------------------

def test_claim_returns_none_when_queue_empty(db, seed):
    _material(db, seed, status="done")
    assert q.claim_next_job(db) is None


def test_claim_marks_oldest_pending_processing(db, seed):
    newer = _material(db, seed, created_ago=datetime.timedelta(minutes=1))
    older = _material(db, seed, created_ago=datetime.timedelta(minutes=5))

    job = q.claim_next_job(db)

    assert job == (str(older.id), older.file_url)
    db.expire_all()
    claimed = db.get(Material, older.id)
    assert claimed.embedding_status == "processing"
    assert claimed.embedding_attempts == 1
    assert claimed.embedding_updated_at is not None
    assert db.get(Material, newer.id).embedding_status == "pending"


@pytest.mark.parametrize("status, attempts, updated_ago, claimable", [
    ("processing", 1, datetime.timedelta(minutes=1), False),   # live job
    ("processing", 1, datetime.timedelta(minutes=20), True),   # worker died
    ("failed", 1, datetime.timedelta(minutes=1), False),       # in backoff
    ("failed", 1, datetime.timedelta(minutes=11), True),       # backoff over
    ("pending", q.EMBED_MAX_ATTEMPTS, None, False),            # gave up
    ("failed", q.EMBED_MAX_ATTEMPTS, datetime.timedelta(hours=1), False),
    ("done", 1, datetime.timedelta(hours=1), False),
    ("empty", 1, datetime.timedelta(hours=1), False),
])
def test_claim_eligibility(db, seed, status, attempts, updated_ago, claimable):
    m = _material(db, seed, status=status, attempts=attempts, updated_ago=updated_ago)
    job = q.claim_next_job(db)
    assert (job == (str(m.id), m.file_url)) is claimable


def test_concurrent_claims_never_share_a_job(db, seed):
    """Two workers claiming at once get different rows (SKIP LOCKED)."""
    a = _material(db, seed, created_ago=datetime.timedelta(minutes=2))
    b = _material(db, seed, created_ago=datetime.timedelta(minutes=1))

    with Session(database.engine) as s1, Session(database.engine) as s2:
        # s1 holds its row lock (uncommitted) while s2 claims.
        from sqlmodel import select
        locked = s1.exec(select(Material).where(Material.id == a.id)
                         .with_for_update()).one()
        assert locked.id == a.id
        job2 = q.claim_next_job(s2)
        s1.rollback()

    assert job2 == (str(b.id), b.file_url)


# --- running --------------------------------------------------------------

def test_process_next_job_success_marks_done(db, seed, embed_ok):
    m = _material(db, seed)
    # A chunk left by an earlier partial run must be replaced, not duplicated.
    db.add(MaterialChunk(material_id=m.id, content="stale",
                         embedding=[0.0] * 1536, page_number=1))
    db.commit()

    assert q.process_next_job(db) is True

    db.expire_all()
    done = db.get(Material, m.id)
    assert done.embedding_status == "done"
    assert done.embedding_error is None
    assert embed_ok == [str(m.id)]
    from sqlmodel import select
    chunks = db.exec(select(MaterialChunk).where(MaterialChunk.material_id == m.id)).all()
    assert [c.content for c in chunks] == ["chunk"]


def test_process_next_job_no_text_marks_empty(db, seed, monkeypatch):
    monkeypatch.setattr(q, "process_and_embed_pdf", lambda *a: 0)
    m = _material(db, seed)
    q.process_next_job(db)
    db.expire_all()
    assert db.get(Material, m.id).embedding_status == "empty"


def test_process_next_job_failure_marks_failed_with_error(db, seed, monkeypatch):
    def boom(*a):
        raise RuntimeError("Gemini 503")
    monkeypatch.setattr(q, "process_and_embed_pdf", boom)
    m = _material(db, seed)

    assert q.process_next_job(db) is True

    db.expire_all()
    failed = db.get(Material, m.id)
    assert failed.embedding_status == "failed"
    assert failed.embedding_error == "RuntimeError: Gemini 503"
    assert failed.embedding_attempts == 1
    # In backoff: not immediately re-claimed.
    assert q.claim_next_job(db) is None


def test_process_next_job_idle_returns_false(db, seed, embed_ok):
    assert q.process_next_job(db) is False
    assert embed_ok == []


def test_material_deleted_mid_job_is_skipped_quietly(db, seed, monkeypatch):
    material_id = _material(db, seed).id

    def delete_then_embed(file_bytes, mid, session):
        with Session(database.engine) as other:
            other.delete(other.get(Material, material_id)); other.commit()
        return 0
    monkeypatch.setattr(q, "process_and_embed_pdf", delete_then_embed)

    assert q.process_next_job(db) is True  # must not raise

    # Fresh session: `db` still caches the (now deleted) instance.
    with Session(database.engine) as fresh:
        assert fresh.get(Material, material_id) is None


# --- admin re-queue ---------------------------------------------------------

def test_admin_retry_requeues_failed_skipping_backoff(client, db, seed, as_user, embed_ok):
    failed = _material(db, seed, status="failed", attempts=1,
                       updated_ago=datetime.timedelta(minutes=1))
    done = _material(db, seed, status="done", attempts=1,
                     updated_ago=datetime.timedelta(minutes=1))
    as_user(seed.admin_id)

    r = client.post("/api/v1/admin/embeddings/retry")

    assert r.status_code == 200, r.text
    assert r.json() == {"queued": 1}
    db.expire_all()
    assert db.get(Material, failed.id).embedding_status == "pending"
    assert db.get(Material, done.id).embedding_status == "done"
    assert q.process_next_job(db) is True
    assert embed_ok == [str(failed.id)]


def test_admin_retry_requires_admin(client, seed, as_user):
    as_user(seed.student_a_id)
    assert client.post("/api/v1/admin/embeddings/retry").status_code == 403


# --- worker loop -------------------------------------------------------------

def test_worker_loop_drains_queue_then_stops(db, seed, embed_ok):
    a = _material(db, seed, created_ago=datetime.timedelta(minutes=2))
    b = _material(db, seed, created_ago=datetime.timedelta(minutes=1))
    stop = threading.Event()

    t = threading.Thread(target=embed_worker.run, args=(stop, 0.01))
    t.start()
    deadline = datetime.datetime.now() + datetime.timedelta(seconds=10)
    while len(embed_ok) < 2 and datetime.datetime.now() < deadline:
        stop.wait(0.05)
    stop.set()
    t.join(timeout=5)

    assert not t.is_alive()
    assert embed_ok == [str(a.id), str(b.id)]


def test_worker_loop_survives_unexpected_errors(monkeypatch):
    stop = threading.Event()
    calls = []

    def flaky(session):
        calls.append(1)
        if len(calls) == 1:
            raise ConnectionError("Neon unreachable")
        stop.set()
        return False

    monkeypatch.setattr(embed_worker, "process_next_job", flaky)
    monkeypatch.setattr(embed_worker, "ERROR_BACKOFF_SECONDS", 0)
    embed_worker.run(stop, 0)

    assert len(calls) == 2
