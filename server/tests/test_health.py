"""Health endpoints: liveness must never touch the database (it keeps Neon awake)."""
from database import get_session
from main import app


class _DeadSession:
    def exec(self, *_args, **_kwargs):
        raise ConnectionError("Neon unreachable")


def test_health_does_not_use_the_database(client, monkeypatch):
    def fail():
        raise AssertionError("liveness check opened a database session")

    monkeypatch.setitem(app.dependency_overrides, get_session, fail)
    r = client.get("/api/v1/health")
    assert r.status_code == 200
    assert r.json() == {"status": "online"}


def test_db_health_connected(client):
    r = client.get("/api/v1/health/db")
    assert r.status_code == 200
    assert r.json() == {"status": "online", "database": "connected"}


def test_db_health_returns_503_when_database_is_down(client, monkeypatch):
    monkeypatch.setitem(app.dependency_overrides, get_session, _DeadSession)
    r = client.get("/api/v1/health/db")
    assert r.status_code == 503
    assert r.json() == {"status": "degraded", "database": "disconnected"}
