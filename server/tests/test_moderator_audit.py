"""Moderator accountability: role changes and user deletions are audited, the
audit trail survives deleting the staff member who wrote it, and two moderators
acting on each other at once cannot leave the platform without a moderator.
"""
from sqlmodel import Session, select

import database
from main import app
from models import AuditLog, User
from utils.auth_utils import get_verified_user


def _user_logs(db, action):
    db.expire_all()
    return db.exec(
        select(AuditLog).where(AuditLog.action == action).order_by(AuditLog.timestamp)
    ).all()


# --- role changes ---

def test_role_change_is_audited_with_from_and_to(client, seed, as_user, db):
    as_user(seed.moderator_id)
    r = client.put(f"/api/v1/directory/users/{seed.student_a_id}", json={"role": "ADMIN"})
    assert r.status_code == 200, r.text
    assert r.json()["role"] == "ADMIN"

    [log] = _user_logs(db, "change_role")
    assert log.actor_id == seed.moderator_id
    assert log.actor_name == "Mod User"
    assert log.target_type == "user"
    assert log.target_ids == [str(seed.student_a_id)]
    assert log.meta_data == {"targetName": "Student A", "from": "STUDENT", "to": "ADMIN"}


def test_same_role_is_not_audited(client, seed, as_user, db):
    as_user(seed.moderator_id)
    r = client.put(f"/api/v1/directory/users/{seed.student_a_id}", json={"role": "STUDENT"})
    assert r.status_code == 200
    assert _user_logs(db, "change_role") == []


def test_role_already_changed_concurrently_is_not_audited(client, seed, as_user, db, monkeypatch):
    """Two moderators promote the same user at once: the second request reads
    STUDENT, then finds ADMIN once it holds the lock. It must not audit
    "ADMIN → ADMIN"."""
    import routers.directory as directory

    real_lock = directory._lock_actor_and_target

    def lock_after_concurrent_promotion(session, mod, target_id):
        # The other moderator's request commits while this one waits for the lock.
        with Session(database.engine) as other:
            target = other.get(User, target_id)
            target.role = "ADMIN"
            other.add(target)
            other.commit()
        return real_lock(session, mod, target_id)

    monkeypatch.setattr(directory, "_lock_actor_and_target", lock_after_concurrent_promotion)

    as_user(seed.moderator_id)
    r = client.put(f"/api/v1/directory/users/{seed.student_a_id}", json={"role": "ADMIN"})
    assert r.status_code == 200, r.text
    assert r.json()["role"] == "ADMIN"
    assert _user_logs(db, "change_role") == []


def test_rename_with_role_change_records_the_old_name(client, seed, as_user, db):
    as_user(seed.moderator_id)
    r = client.put(
        f"/api/v1/directory/users/{seed.student_a_id}",
        json={"role": "ADMIN", "name": "Renamed"},
    )
    assert r.status_code == 200
    [log] = _user_logs(db, "change_role")
    assert log.meta_data["targetName"] == "Student A"


def test_name_only_update_writes_no_role_entry(client, seed, as_user, db):
    as_user(seed.moderator_id)
    r = client.put(f"/api/v1/directory/users/{seed.student_a_id}", json={"name": "New Name"})
    assert r.status_code == 200
    assert _user_logs(db, "change_role") == []


def test_own_role_change_still_rejected_and_not_audited(client, seed, as_user, db):
    as_user(seed.moderator_id)
    r = client.put(f"/api/v1/directory/users/{seed.moderator_id}", json={"role": "STUDENT"})
    assert r.status_code == 400
    assert _user_logs(db, "change_role") == []


# --- deletions ---

def test_user_deletion_is_audited_without_email(client, seed, as_user, db):
    as_user(seed.moderator_id)
    r = client.delete(f"/api/v1/directory/users/{seed.student_a_id}")
    assert r.status_code == 204

    [log] = _user_logs(db, "delete_user")
    assert log.actor_id == seed.moderator_id
    assert log.target_ids == [str(seed.student_a_id)]
    assert log.meta_data == {"targetName": "Student A", "role": "STUDENT"}
    assert "email" not in log.meta_data


def test_deleting_staff_keeps_their_audit_trail(client, seed, as_user, db):
    # The admin does some moderation work...
    db.add(AuditLog(
        actor_id=seed.admin_id, actor_name="Admin User", action="approve",
        target_type="file_request", target_ids=["x"], meta_data={"title": "Notes"},
    ))
    db.commit()

    # ...then a moderator deletes the admin's account.
    as_user(seed.moderator_id)
    assert client.delete(f"/api/v1/directory/users/{seed.admin_id}").status_code == 204

    [kept] = _user_logs(db, "approve")
    assert kept.actor_id is None
    assert kept.actor_name == "Admin User"
    assert db.get(User, seed.admin_id) is None


def test_audit_endpoint_serves_entries_whose_actor_was_deleted(client, seed, as_user, db):
    db.add(AuditLog(
        actor_id=seed.admin_id, actor_name="Admin User", action="approve",
        target_type="file_request", target_ids=["x"], meta_data={"title": "Notes"},
    ))
    db.commit()
    as_user(seed.moderator_id)
    client.delete(f"/api/v1/directory/users/{seed.admin_id}")

    r = client.get("/api/v1/admin/audit-logs?action=approve")
    assert r.status_code == 200
    [entry] = r.json()
    assert entry["actorId"] is None
    assert entry["actorName"] == "Admin User"


def test_audit_endpoint_filters_by_actor(client, seed, as_user, db):
    for actor, name in ((seed.admin_id, "Admin User"), (seed.moderator_id, "Mod User")):
        db.add(AuditLog(actor_id=actor, actor_name=name, action="approve",
                        target_type="file_request", target_ids=["x"]))
    db.commit()
    as_user(seed.moderator_id)
    r = client.get(f"/api/v1/admin/audit-logs?actorId={seed.admin_id}")
    assert r.status_code == 200
    assert [e["actorName"] for e in r.json()] == ["Admin User"]


# --- two moderators acting on each other ---

def _act_as_stale_moderator(user_id):
    """Authenticate with a User object that still says MODERATOR, as if the
    request passed the role gate just before another moderator demoted it."""
    def _override():
        return User(id=user_id, auth0_id="auth0|stale", email="stale@post.jce.ac.il",
                    name="Stale Mod", role="MODERATOR")
    app.dependency_overrides[get_verified_user] = _override


def _second_moderator(db):
    other = User(auth0_id="auth0|mod-2", email="mod2@post.jce.ac.il",
                 name="Mod Two", role="MODERATOR")
    db.add(other); db.commit(); db.refresh(other)
    return other.id


def test_demoted_moderator_cannot_demote_the_other_one(client, seed, as_user, db):
    other_id = _second_moderator(db)
    # Mod Two demotes Mod User first.
    as_user(other_id)
    assert client.put(f"/api/v1/directory/users/{seed.moderator_id}",
                      json={"role": "STUDENT"}).status_code == 200

    # Mod User's request was already past the gate; the lock re-check stops it.
    _act_as_stale_moderator(seed.moderator_id)
    r = client.put(f"/api/v1/directory/users/{other_id}", json={"role": "STUDENT"})
    assert r.status_code == 403
    db.expire_all()
    assert db.get(User, other_id).role == "MODERATOR"
    assert [l.meta_data["targetName"] for l in _user_logs(db, "change_role")] == ["Mod User"]


def test_demoted_moderator_cannot_delete_the_other_one(client, seed, as_user, db):
    other_id = _second_moderator(db)
    as_user(other_id)
    assert client.put(f"/api/v1/directory/users/{seed.moderator_id}",
                      json={"role": "STUDENT"}).status_code == 200

    _act_as_stale_moderator(seed.moderator_id)
    r = client.delete(f"/api/v1/directory/users/{other_id}")
    assert r.status_code == 403
    db.expire_all()
    assert db.get(User, other_id) is not None
    assert _user_logs(db, "delete_user") == []


def test_moderator_can_still_manage_another_moderator(client, seed, as_user, db):
    other_id = _second_moderator(db)
    as_user(seed.moderator_id)
    assert client.put(f"/api/v1/directory/users/{other_id}",
                      json={"role": "ADMIN"}).status_code == 200
    assert client.delete(f"/api/v1/directory/users/{other_id}").status_code == 204


# --- request stats: oldest pending item, for the "needs attention" view ---

def _pending(db, seed, created_at, status="pending"):
    from models import FileRequest
    db.add(FileRequest(
        user_id=seed.student_a_id, course_id=seed.course_id, type_id=seed.type_id,
        lecturer_id=seed.lecturer_id, title="Notes", academic_year=1, material_year=2025,
        file_url="pending_uploads/x.pdf", status=status, created_at=created_at,
    ))
    db.commit()


def test_request_stats_without_pending_has_no_oldest(client, seed, as_user):
    as_user(seed.moderator_id)
    r = client.get("/api/v1/admin/requests/stats")
    assert r.status_code == 200
    assert r.json()["pending"] == 0
    assert r.json()["oldestPendingAt"] is None


def test_request_stats_reports_oldest_pending_in_utc(client, seed, as_user, db):
    from datetime import datetime, timezone
    _pending(db, seed, datetime(2026, 12, 1, 8, 0, tzinfo=timezone.utc))
    _pending(db, seed, datetime(2026, 12, 5, 8, 0, tzinfo=timezone.utc))
    # A rejected older one doesn't count.
    _pending(db, seed, datetime(2026, 11, 1, 8, 0, tzinfo=timezone.utc), status="rejected")

    as_user(seed.moderator_id)
    body = client.get("/api/v1/admin/requests/stats").json()
    assert body["pending"] == 2
    assert datetime.fromisoformat(body["oldestPendingAt"]) == datetime(2026, 12, 1, 8, 0, tzinfo=timezone.utc)
