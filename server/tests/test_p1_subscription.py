"""AI subscription gate: only subscribed accounts (and staff) reach the AI assistant;
only moderators can grant or revoke a subscription, and every change is audited.

The gated requests use a nonexistent fileId, so a request that passes the gate
stops at 404 before any Gemini call.
"""
from uuid import uuid4

import pytest
from sqlmodel import select

from models import AuditLog, User

CHAT = "/api/v1/assistant/chat"


def _chat(client):
    return client.post(CHAT, json={"fileId": str(uuid4()), "message": "hello"})


def test_sub_001_unsubscribed_student_gets_402(client, seed, as_user):
    as_user(seed.student_a_id)
    r = _chat(client)
    assert r.status_code == 402
    assert "subscription" in r.json()["detail"].lower()


@pytest.mark.parametrize("who", ["subscriber_id", "admin_id", "moderator_id"])
def test_sub_002_subscribers_and_staff_pass_gate(client, seed, as_user, who):
    as_user(getattr(seed, who))
    assert _chat(client).status_code == 404  # past the gate; file doesn't exist


def test_sub_003_moderator_toggles_subscription_with_audit(client, seed, as_user, db):
    as_user(seed.moderator_id)
    url = f"/api/v1/directory/users/{seed.student_a_id}"

    r = client.put(url, json={"isSubscribed": True})
    assert r.status_code == 200
    assert r.json()["is_subscribed"] is True

    # Re-sending the same value is a no-op: no duplicate audit entry.
    assert client.put(url, json={"isSubscribed": True}).status_code == 200

    r = client.put(url, json={"isSubscribed": False})
    assert r.status_code == 200
    assert r.json()["is_subscribed"] is False

    logs = db.exec(
        select(AuditLog).where(AuditLog.target_type == "user").order_by(AuditLog.timestamp)
    ).all()
    assert [l.action for l in logs] == ["grant_subscription", "revoke_subscription"]
    assert all(l.target_ids == [str(seed.student_a_id)] for l in logs)
    assert all(l.actor_id == seed.moderator_id for l in logs)


def test_sub_004_grant_unlocks_and_revoke_relocks_ai(client, seed, as_user):
    url = f"/api/v1/directory/users/{seed.student_a_id}"
    as_user(seed.moderator_id)
    client.put(url, json={"isSubscribed": True})
    as_user(seed.student_a_id)
    assert _chat(client).status_code == 404

    as_user(seed.moderator_id)
    client.put(url, json={"isSubscribed": False})
    as_user(seed.student_a_id)
    assert _chat(client).status_code == 402


@pytest.mark.parametrize("who", ["admin_id", "student_a_id", "subscriber_id"])
def test_sub_005_only_moderators_can_toggle(client, seed, as_user, db, who):
    as_user(getattr(seed, who))
    r = client.put(f"/api/v1/directory/users/{seed.student_b_id}", json={"isSubscribed": True})
    assert r.status_code == 403
    assert db.get(User, seed.student_b_id).is_subscribed is False


def test_sub_006_subscription_visible_in_me_and_user_list(client, seed, as_user):
    as_user(seed.subscriber_id)
    assert client.get("/api/v1/me").json()["is_subscribed"] is True

    as_user(seed.moderator_id)
    users = client.get("/api/v1/directory/users", params={"subscribed": "true"}).json()
    assert [u["id"] for u in users] == [str(seed.subscriber_id)]
    assert users[0]["is_subscribed"] is True
