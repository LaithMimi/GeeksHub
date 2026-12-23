"""Embedding job queue + worker (utils/embed_queue.py, embed_worker.py).

GCS is a MagicMock (conftest); process_and_embed_pdf is stubbed so no Gemini
call is ever made. Claiming runs for real against Postgres, including
FOR UPDATE SKIP LOCKED.
"""
import datetime
import os
import threading
import time
from uuid import uuid4

import pytest
from sqlmodel import Session, select

import database
import embed_worker
import runtime_setup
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

    assert job == (str(older.id), older.file_url, 1)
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
    assert (job == (str(m.id), m.file_url, attempts + 1)) is claimable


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

    assert job2 == (str(b.id), b.file_url, 1)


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


def test_worker_idle_wait_doubles_to_cap_and_resets_after_work(monkeypatch):
    results = iter([False, False, False, False, True, False, False])
    waits = []

    class FakeStop:
        def is_set(self):
            return len(waits) == 6

        def wait(self, seconds):
            waits.append(seconds)

    monkeypatch.setattr(embed_worker, "process_next_job", lambda session: next(results))
    embed_worker.run(FakeStop(), 5, 15)

    assert waits == [5, 10, 15, 15, 5, 10]


# --- lease and fencing (a claim is identified by its attempt number) --------

def _fresh(material_id):
    """Reads the row through a new Session, bypassing `db`'s identity map."""
    with Session(database.engine) as s:
        return s.get(Material, material_id)


def test_renew_lease_only_while_claim_is_held(db, seed):
    m = _material(db, seed)
    _, _, attempt = q.claim_next_job(db)

    assert q.renew_lease(db, str(m.id), attempt) is True
    assert q.renew_lease(db, str(m.id), attempt + 1) is False  # someone else's claim


def test_long_job_keeps_renewing_its_lease(db, seed, monkeypatch):
    """A job running past the renew interval pushes its stale deadline forward,
    so another worker never sees it as stalled."""
    monkeypatch.setattr(q, "EMBED_LEASE_RENEW_EVERY", datetime.timedelta(milliseconds=50))
    m = _material(db, seed)
    seen = {}

    def slow_embed(file_bytes, material_id, session):
        seen["claimed_at"] = _fresh(m.id).embedding_updated_at
        time.sleep(0.4)
        seen["renewed_at"] = _fresh(m.id).embedding_updated_at
        return 1

    monkeypatch.setattr(q, "process_and_embed_pdf", slow_embed)
    q.process_next_job(db)

    assert seen["renewed_at"] > seen["claimed_at"]
    assert _fresh(m.id).embedding_status == "done"


def test_outcome_not_recorded_after_admin_requeue_mid_job(db, seed, monkeypatch):
    """If the row is re-queued while a worker runs it, that worker's late
    'done' must not overwrite the new pending state."""
    m = _material(db, seed)

    def embed_while_requeued(file_bytes, material_id, session):
        with Session(database.engine) as other:
            other.exec(q.update(Material).where(Material.id == m.id)
                       .values(embedding_status="pending"))
            other.commit()
        return 1

    monkeypatch.setattr(q, "process_and_embed_pdf", embed_while_requeued)
    q.process_next_job(db)

    assert _fresh(m.id).embedding_status == "pending"


def test_outcome_not_recorded_after_reclaim_by_another_worker(db, seed, monkeypatch):
    """A worker whose lease lapsed and was re-claimed (attempt bumped) records
    nothing; the newer claim owns the row."""
    m = _material(db, seed)

    def embed_while_reclaimed(file_bytes, material_id, session):
        with Session(database.engine) as other:
            other.exec(q.update(Material).where(Material.id == m.id)
                       .values(embedding_attempts=Material.embedding_attempts + 1))
            other.commit()
        raise RuntimeError("late failure from the old claim")

    monkeypatch.setattr(q, "process_and_embed_pdf", embed_while_reclaimed)
    q.process_next_job(db)

    row = _fresh(m.id)
    assert row.embedding_status == "processing"
    assert row.embedding_error is None
    assert row.embedding_attempts == 2


def test_requeue_skips_rows_claimed_after_they_were_read(db, seed):
    """Admin retry reads a stalled row, a worker claims it in between, then the
    retry runs: the live claim must be left alone."""
    m = _material(db, seed, status="processing", attempts=1,
                  updated_ago=datetime.timedelta(minutes=20))
    batch = q.find_embeddings_to_retry(db)
    assert [x.id for x in batch] == [m.id]

    with Session(database.engine) as worker:
        assert q.claim_next_job(worker) is not None   # attempt 2, fresh timestamp

    assert q.requeue(db, batch) == 0
    row = _fresh(m.id)
    assert (row.embedding_status, row.embedding_attempts) == ("processing", 2)


def test_requeue_returns_count_of_rows_changed(db, seed):
    a = _material(db, seed, status="failed", attempts=1,
                  updated_ago=datetime.timedelta(minutes=1))
    b = _material(db, seed, status="pending", attempts=0)  # never touched: NULL timestamp
    assert q.requeue(db, q.find_embeddings_to_retry(db)) == 2
    assert _fresh(a.id).embedding_status == "pending"
    assert _fresh(b.id).embedding_updated_at is not None


# --- runtime setup --------------------------------------------------------

def test_gcp_credentials_path_from_server_env_file_is_respected(tmp_path, monkeypatch):
    """A path set only in server/.env wins over the gcp_key.json default."""
    (tmp_path / ".env").write_text("GOOGLE_APPLICATION_CREDENTIALS=keys/custom.json\n")
    monkeypatch.setattr(runtime_setup, "_SERVER_DIR", tmp_path)
    monkeypatch.delenv("GOOGLE_APPLICATION_CREDENTIALS", raising=False)

    runtime_setup.resolve_gcp_credentials()

    assert os.environ["GOOGLE_APPLICATION_CREDENTIALS"] == str(tmp_path / "keys/custom.json")


def test_gcp_credentials_env_var_beats_env_file(tmp_path, monkeypatch):
    (tmp_path / ".env").write_text("GOOGLE_APPLICATION_CREDENTIALS=from_file.json\n")
    monkeypatch.setattr(runtime_setup, "_SERVER_DIR", tmp_path)
    from_env = str(tmp_path / "from_env.json")  # absolute on every OS
    monkeypatch.setenv("GOOGLE_APPLICATION_CREDENTIALS", from_env)

    runtime_setup.resolve_gcp_credentials()

    assert os.environ["GOOGLE_APPLICATION_CREDENTIALS"] == from_env
