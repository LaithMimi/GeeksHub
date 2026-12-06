"""B0 — deleting a material (admin delete, undo-approve, metadata edit).

Before the fix, DELETE /api/v1/files/{id} and PUT /api/v1/files/{id} built an
AuditLog with fields the model doesn't have (so the insert failed), and no FK
to materials.id had ON DELETE CASCADE (so any chunk/note/recent/viewing row
blocked the delete). GCS is a MagicMock from conftest.
"""
from unittest.mock import patch

from sqlmodel import select

from models import (
    AuditLog,
    FileRequest,
    FileViewingSession,
    Material,
    MaterialChunk,
    UserNote,
    UserRecentFile,
)


def _material(db, seed, *, material_id=None):
    kwargs = {"id": material_id} if material_id else {}
    m = Material(title="Midterm 2024", academic_year=1, material_year=2024,
                 course_id=seed.course_id, lecturer_id=seed.lecturer_id,
                 type_id=seed.type_id, uploader_id=seed.student_a_id,
                 file_url="materials/midterm.pdf", **kwargs)
    db.add(m); db.commit(); db.refresh(m)
    return m


def _add_dependents(db, seed, material_id):
    """One row in each table that references materials.id, from another user."""
    db.add(MaterialChunk(material_id=material_id, content="page 1", embedding=[0.0] * 1536,
                         page_number=1))
    db.add(UserNote(user_id=seed.student_b_id, file_id=material_id, content="my note"))
    db.add(UserRecentFile(user_id=seed.student_b_id, file_id=material_id))
    db.add(FileViewingSession(user_id=seed.student_b_id, file_id=material_id,
                              course_id=seed.course_id))
    db.commit()


def _dependent_counts(db, material_id):
    return {
        "chunks": len(db.exec(select(MaterialChunk).where(MaterialChunk.material_id == material_id)).all()),
        "notes": len(db.exec(select(UserNote).where(UserNote.file_id == material_id)).all()),
        "recents": len(db.exec(select(UserRecentFile).where(UserRecentFile.file_id == material_id)).all()),
        "views": len(db.exec(select(FileViewingSession).where(FileViewingSession.file_id == material_id)).all()),
    }


NONE_LEFT = {"chunks": 0, "notes": 0, "recents": 0, "views": 0}


def test_delete_material_with_dependents(client, seed, as_user, db):
    mid = _material(db, seed).id
    _add_dependents(db, seed, mid)
    assert _dependent_counts(db, mid) == {"chunks": 1, "notes": 1, "recents": 1, "views": 1}

    as_user(seed.admin_id)
    r = client.delete(f"/api/v1/files/{mid}")

    assert r.status_code == 200, r.text
    db.expire_all()
    assert db.get(Material, mid) is None
    assert _dependent_counts(db, mid) == NONE_LEFT


def test_delete_material_writes_audit_entry(client, seed, as_user, db):
    m = _material(db, seed)
    as_user(seed.admin_id)

    assert client.delete(f"/api/v1/files/{m.id}").status_code == 200

    logs = db.exec(select(AuditLog).where(AuditLog.action == "Delete")).all()
    assert len(logs) == 1
    log = logs[0]
    assert log.actor_id == seed.admin_id
    assert log.actor_name == "Admin User"
    assert log.target_type == "material"
    assert log.target_ids == [str(m.id)]
    assert log.meta_data == {"targetName": "Midterm 2024"}


def test_delete_material_removes_blob_after_commit(client, seed, as_user, db):
    m = _material(db, seed)
    as_user(seed.admin_id)

    with patch("routers.files.storage_client") as storage:
        assert client.delete(f"/api/v1/files/{m.id}").status_code == 200

    storage.bucket.return_value.blob.assert_called_once_with("materials/midterm.pdf")
    storage.bucket.return_value.blob.return_value.delete.assert_called_once()


def test_delete_material_survives_gcs_failure(client, seed, as_user, db):
    """The row is already committed; a failed blob delete only leaves an orphan blob."""
    mid = _material(db, seed).id
    as_user(seed.admin_id)

    with patch("routers.files.storage_client") as storage:
        storage.bucket.return_value.blob.return_value.delete.side_effect = RuntimeError("gcs down")
        r = client.delete(f"/api/v1/files/{mid}")

    assert r.status_code == 200
    db.expire_all()
    assert db.get(Material, mid) is None


def test_delete_missing_material_is_404(client, seed, as_user):
    as_user(seed.admin_id)
    assert client.delete("/api/v1/files/00000000-0000-0000-0000-000000000000").status_code == 404


def test_student_cannot_delete_material(client, seed, as_user, db):
    m = _material(db, seed)
    as_user(seed.student_a_id)

    assert client.delete(f"/api/v1/files/{m.id}").status_code == 403
    db.expire_all()
    assert db.get(Material, m.id) is not None


def test_update_material_writes_audit_entry(client, seed, as_user, db):
    m = _material(db, seed)
    as_user(seed.admin_id)

    r = client.put(f"/api/v1/files/{m.id}", json={"title": "Midterm 2024 (A)"})

    assert r.status_code == 200, r.text
    assert r.json()["title"] == "Midterm 2024 (A)"
    log = db.exec(select(AuditLog).where(AuditLog.action == "Update")).one()
    assert log.actor_id == seed.admin_id
    assert log.target_ids == [str(m.id)]
    assert log.meta_data == {"targetName": "Midterm 2024 (A)"}


def test_undo_approve_with_dependents(client, seed, as_user, db):
    """undo-approve deletes the Material (same id as the request); viewers' rows must not block it."""
    req = FileRequest(user_id=seed.student_a_id, course_id=seed.course_id, type_id=seed.type_id,
                      lecturer_id=seed.lecturer_id, title="Midterm 2024", academic_year=1,
                      material_year=2024, file_url="materials/midterm.pdf", status="approved")
    db.add(req); db.commit(); db.refresh(req)
    rid = req.id
    _material(db, seed, material_id=rid)
    _add_dependents(db, seed, rid)

    as_user(seed.admin_id)
    r = client.post(f"/api/v1/admin/requests/{rid}/undo-approve")

    assert r.status_code == 200, r.text
    db.expire_all()
    assert db.get(Material, rid) is None
    assert db.get(FileRequest, rid).status == "pending"
    assert _dependent_counts(db, rid) == NONE_LEFT
