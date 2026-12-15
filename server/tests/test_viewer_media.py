"""Image materials in the viewer, and session-end.

- Stream endpoints and GET /files/{id} report the stored file's real MIME type
  (images used to be labelled application/pdf and could not be opened).
- An image is a single page, so a viewing session over it can complete.
- POST /me/viewer/session-end stamps ended_at once.
"""
from datetime import datetime
from unittest.mock import MagicMock
from uuid import UUID

import pytest

import routers.admin as admin_router
import routers.files as files_router
from models import FileRequest, FileViewingSession, Material
from utils.upload_utils import is_image_path, media_type_for_path

SESSION_START = "/api/v1/me/viewer/session-start"
SESSION_END = "/api/v1/me/viewer/session-end"
PNG_BYTES = b"\x89PNG\r\n\x1a\n" + b"\x00" * 16


def _material(db, seed, file_url):
    mat = Material(title="Whiteboard photo", academic_year=1, material_year=2025,
                   course_id=seed.course_id, lecturer_id=seed.lecturer_id,
                   type_id=seed.type_id, uploader_id=seed.student_b_id,
                   file_url=file_url)
    db.add(mat); db.commit(); db.refresh(mat)
    return mat


def _fake_storage(monkeypatch, module, payload=PNG_BYTES):
    """Points module.storage_client at a bucket whose blob streams `payload`."""
    blob = MagicMock()
    blob.exists.return_value = True
    blob.generate_signed_url.return_value = "https://storage.example/signed"
    blob.open.return_value.__enter__.return_value.read.side_effect = [payload, b""]
    client = MagicMock()
    client.bucket.return_value.blob.return_value = blob
    monkeypatch.setattr(module, "storage_client", client)
    return blob


@pytest.mark.parametrize("path, expected", [
    ("Course/notes.pdf", "application/pdf"),
    ("Course/photo.png", "image/png"),
    ("Course/photo.JPG", "image/jpeg"),
    ("Course/photo.jpeg", "image/jpeg"),
    ("pending/deck.pptx", "application/vnd.openxmlformats-officedocument.presentationml.presentation"),
    ("Course/unknown.bin", "application/octet-stream"),
    ("Course/no_extension", "application/octet-stream"),
    (None, "application/octet-stream"),
])
def test_media_type_for_path(path, expected):
    assert media_type_for_path(path) == expected


def test_is_image_path():
    assert is_image_path("a/b.png") and is_image_path("a/b.jpg")
    assert not is_image_path("a/b.pdf")


def test_stream_serves_image_with_its_real_type(client, seed, as_user, db, monkeypatch):
    mat = _material(db, seed, "Intro_to_SE/photo.png")
    _fake_storage(monkeypatch, files_router)
    as_user(seed.student_a_id)

    r = client.get(f"/api/v1/files/{mat.id}/stream")
    assert r.status_code == 200, r.text
    assert r.headers["content-type"] == "image/png"
    assert r.content == PNG_BYTES


def test_stream_still_serves_pdf_as_pdf(client, seed, as_user, db, monkeypatch):
    mat = _material(db, seed, "Intro_to_SE/lecture.pdf")
    _fake_storage(monkeypatch, files_router, payload=b"%PDF-1.7")
    as_user(seed.student_a_id)

    r = client.get(f"/api/v1/files/{mat.id}/stream")
    assert r.headers["content-type"] == "application/pdf"


def test_get_file_reports_content_type(client, seed, as_user, db, monkeypatch):
    mat = _material(db, seed, "Intro_to_SE/photo.jpg")
    _fake_storage(monkeypatch, files_router)
    as_user(seed.student_a_id)

    r = client.get(f"/api/v1/files/{mat.id}")
    assert r.status_code == 200, r.text
    assert r.json()["contentType"] == "image/jpeg"


def test_admin_request_preview_serves_image_type(client, seed, as_user, db, monkeypatch):
    req = FileRequest(user_id=seed.student_a_id, course_id=seed.course_id,
                      lecturer_id=seed.lecturer_id, type_id=seed.type_id,
                      title="Photo", academic_year=1, material_year=2025,
                      file_url="pending/photo.png")
    db.add(req); db.commit(); db.refresh(req)
    _fake_storage(monkeypatch, admin_router)
    as_user(seed.admin_id)

    r = client.get(f"/api/v1/admin/requests/{req.id}/preview")
    assert r.status_code == 200, r.text
    assert r.headers["content-type"] == "image/png"


def test_image_session_is_a_single_page(client, seed, as_user, db):
    mat = _material(db, seed, "Intro_to_SE/photo.png")
    as_user(seed.student_a_id)

    r = client.post(SESSION_START, json={"file_id": str(mat.id)})
    vs = db.get(FileViewingSession, UUID(r.json()["sessionId"]))
    assert vs.total_pages == 1
    assert vs.required_active_seconds == int(1 * 45 * 0.60)


def test_session_end_records_end_time_once(client, seed, as_user, db):
    mat = _material(db, seed, "Intro_to_SE/lecture.pdf")
    as_user(seed.student_a_id)
    session_id = client.post(SESSION_START, json={"file_id": str(mat.id)}).json()["sessionId"]

    first = client.post(SESSION_END, json={"session_id": session_id})
    assert first.status_code == 200, first.text
    db.expire_all()
    ended_at = db.get(FileViewingSession, UUID(session_id)).ended_at
    assert ended_at is not None

    second = client.post(SESSION_END, json={"session_id": session_id})
    assert second.status_code == 200
    db.expire_all()
    assert db.get(FileViewingSession, UUID(session_id)).ended_at == ended_at, \
        "a repeated session-end must not move the end time"


def test_session_end_rejects_other_users_session(client, seed, as_user, db):
    mat = _material(db, seed, "Intro_to_SE/lecture.pdf")
    as_user(seed.student_a_id)
    session_id = client.post(SESSION_START, json={"file_id": str(mat.id)}).json()["sessionId"]

    as_user(seed.student_b_id)
    r = client.post(SESSION_END, json={"session_id": session_id})
    assert r.status_code == 404
    db.expire_all()
    assert db.get(FileViewingSession, UUID(session_id)).ended_at is None



def test_session_end_does_not_overwrite_a_concurrent_first_end(client, seed, as_user, db, monkeypatch):
    """Another request stamps ended_at after this one has read the row as
    unended: the conditional UPDATE must keep that first timestamp."""
    from sqlalchemy import update
    from sqlalchemy.orm.attributes import set_committed_value
    import routers.viewer as viewer_router

    mat = _material(db, seed, "Intro_to_SE/lecture.pdf")
    as_user(seed.student_a_id)
    session_id = client.post(SESSION_START, json={"file_id": str(mat.id)}).json()["sessionId"]

    first_end = datetime(2026, 1, 1, 12, 0, 0)
    real_get = viewer_router.Session.get

    def get_then_race(self, model, ident, *args, **kwargs):
        row = real_get(self, model, ident, *args, **kwargs)
        if model is FileViewingSession and row is not None:
            # The overlapping request commits its end time first...
            self.exec(update(FileViewingSession)
                      .where(FileViewingSession.id == row.id).values(ended_at=first_end))
            self.commit()
            # ...but this request still holds the stale "not ended" read.
            set_committed_value(row, "ended_at", None)
        return row

    monkeypatch.setattr(viewer_router.Session, "get", get_then_race)
    r = client.post(SESSION_END, json={"session_id": session_id})
    monkeypatch.undo()

    assert r.status_code == 200, r.text
    db.expire_all()
    assert db.get(FileViewingSession, UUID(session_id)).ended_at == first_end
