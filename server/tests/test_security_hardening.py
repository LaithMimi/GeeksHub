"""Security hardening: proxy-secret guard, user-free AI prompt cache, and
collision-free upload names. (Heartbeat time capping lives in test_p1_viewer.)
"""
import io
import re
from unittest.mock import MagicMock

import pytest
from sqlmodel import select

import routers.ai as ai_module
from models import FileRequest, Material, MaterialChunk, User
from routers.files import pending_upload_name
from utils.proxy_guard import PROXY_SECRET_HEADER

SECRET = "s3cret-value-for-tests"
PDF_BYTES = b"%PDF-1.4\n" + b"0" * 64


# --- Proxy secret guard -----------------------------------------------------

@pytest.fixture()
def proxy_secret(monkeypatch):
    monkeypatch.setenv("PROXY_SHARED_SECRET", SECRET)


def test_guard_off_when_secret_unset(client, monkeypatch):
    monkeypatch.delenv("PROXY_SHARED_SECRET", raising=False)
    assert client.get("/api/v1/years").status_code == 200


@pytest.mark.parametrize("headers", [{}, {PROXY_SECRET_HEADER: "wrong"}, {PROXY_SECRET_HEADER: ""}])
def test_guard_rejects_missing_or_wrong_secret(client, proxy_secret, headers):
    r = client.get("/api/v1/years", headers=headers)
    assert r.status_code == 403
    assert r.json() == {"detail": "Forbidden."}


def test_guard_rejects_before_auth_and_rate_limits(client, proxy_secret):
    # A direct-to-Render signin never reaches Auth0 or the limiter's buckets.
    r = client.post("/api/v1/signin", json={"email": "a@post.jce.ac.il", "password": "x"})
    assert r.status_code == 403


def test_guard_accepts_correct_secret(client, proxy_secret):
    r = client.get("/api/v1/years", headers={PROXY_SECRET_HEADER: SECRET})
    assert r.status_code == 200


def test_guard_exempts_health_check(client, proxy_secret):
    assert client.get("/api/v1/health").status_code != 403


# --- AI prompt holds nothing user-specific ------------------------------------

@pytest.fixture()
def gemini(monkeypatch):
    fake = MagicMock(name="gemini_client")
    reply = fake.chats.create.return_value.send_message.return_value
    reply.text = "ok"
    reply.function_calls = None
    fake.caches.create.return_value.name = "cachedContents/test"
    monkeypatch.setattr(ai_module, "client", fake)
    ai_module._active_document_caches.clear()
    yield fake
    ai_module._active_document_caches.clear()


def _material_with_text(db, seed, text):
    mat = Material(title="Big lecture", academic_year=1, material_year=2025,
                   course_id=seed.course_id, lecturer_id=seed.lecturer_id,
                   type_id=seed.type_id, uploader_id=seed.student_b_id,
                   file_url="Intro_to_SE/big.pdf")
    db.add(mat); db.commit(); db.refresh(mat)
    db.add(MaterialChunk(material_id=mat.id, content=text, embedding=[0.0] * 1536, page_number=1))
    db.commit()
    return mat


def _prompts_sent(gemini) -> str:
    """Every system instruction and cached content handed to Gemini, as text."""
    out = []
    for call in gemini.chats.create.call_args_list + gemini.caches.create.call_args_list:
        out.append(repr(call))
    return "\n".join(out)


@pytest.mark.parametrize("doc_size", [100, 140_000], ids=["small-uncached", "large-cached"])
def test_ai_prompt_omits_user_name(client, seed, as_user, db, gemini, doc_size):
    subscriber = db.get(User, seed.subscriber_id)
    mat = _material_with_text(db, seed, "x" * doc_size)

    as_user(seed.subscriber_id)
    r = client.post("/api/v1/assistant/chat", json={"fileId": str(mat.id), "message": "hi"})
    assert r.status_code == 200, r.text

    sent = _prompts_sent(gemini)
    assert gemini.chats.create.called
    assert subscriber.name not in sent
    if doc_size > 135_000:
        assert gemini.caches.create.called, "large documents go through the shared cache"


def test_ai_cache_shared_across_students_carries_no_name(client, seed, as_user, db, gemini):
    mat = _material_with_text(db, seed, "y" * 140_000)
    first = db.get(User, seed.subscriber_id)

    as_user(seed.subscriber_id)
    assert client.post("/api/v1/assistant/chat", json={"fileId": str(mat.id), "message": "hi"}).status_code == 200
    as_user(seed.admin_id)  # staff have AI access too
    assert client.post("/api/v1/assistant/chat", json={"fileId": str(mat.id), "message": "hi"}).status_code == 200

    assert gemini.caches.create.call_count == 1, "second student reuses the first one's cache"
    assert first.name not in repr(gemini.caches.create.call_args)


# --- Upload names never collide -----------------------------------------------

def _upload(client, seed, filename="exam.pdf"):
    return client.post(
        f"/api/v1/courses/{seed.course_id}/upload",
        data={"title": "Exam", "academic_year": 1, "material_year": 2025,
              "type_id": str(seed.type_id), "lecturer_id": str(seed.lecturer_id),
              "notes": "n"},
        files={"file": (filename, io.BytesIO(PDF_BYTES), "application/pdf")},
    )


def test_same_filename_uploads_get_distinct_blobs(client, seed, as_user, db):
    as_user(seed.student_a_id)
    assert _upload(client, seed).status_code == 200
    as_user(seed.student_b_id)
    assert _upload(client, seed).status_code == 200

    urls = [r.file_url for r in db.exec(select(FileRequest)).all()]
    assert len(urls) == 2 and len(set(urls)) == 2
    for url in urls:
        assert re.fullmatch(r"pending_uploads/exam_[0-9a-f]{32}\.pdf", url), url


@pytest.mark.parametrize("original,expected_base", [
    ("Lecture 3 (final).pdf", "Lecture_3__final_"),
    ("../../etc/passwd.pdf", "______etc_passwd"),
    ("סיכום.pdf", "סיכום"),
    (".pdf", "_pdf"),  # splitext treats a dotfile name as having no extension
    ("", "upload"),
    (None, "upload"),
])
def test_pending_upload_name(original, expected_base):
    name = pending_upload_name(original, ".pdf")
    assert re.fullmatch(re.escape(expected_base) + r"_[0-9a-f]{32}\.pdf", name), name
    assert "/" not in name
