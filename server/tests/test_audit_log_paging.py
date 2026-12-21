"""GET /api/v1/admin/audit-logs: server-side paging and search.

With `page` the endpoint returns {data, total, page, limit}; without it, the
latest entries as a bare list (the moderator dashboard's recent-activity card
uses that, and an older frontend keeps working during a split deploy).
"""
import datetime

from models import AuditLog

BASE = datetime.datetime(2026, 1, 1, tzinfo=datetime.timezone.utc)
URL = "/api/v1/admin/audit-logs"


def _log(db, *, minutes=0, action="approve", actor_id=None, actor_name="Admin User", meta=None, ts=None):
    log = AuditLog(
        timestamp=ts or BASE + datetime.timedelta(minutes=minutes),
        actor_id=actor_id, actor_name=actor_name, action=action,
        target_type="file_request", target_ids=["x"], meta_data=meta or {},
    )
    db.add(log); db.commit(); db.refresh(log)
    return log


def _names(body):
    return [row["metaData"]["targetName"] for row in body["data"]]


def test_legacy_list_without_page(client, db, seed, as_user):
    as_user(seed.admin_id)
    for i in range(3):
        _log(db, minutes=i, meta={"title": f"t{i}"})

    body = client.get(f"{URL}?limit=2").json()

    assert isinstance(body, list)
    assert [r["metaData"]["targetName"] for r in body] == ["t2", "t1"]


def test_page_envelope_newest_first(client, db, seed, as_user):
    as_user(seed.admin_id)
    for i in range(5):
        _log(db, minutes=i, meta={"title": f"t{i}"})

    body = client.get(f"{URL}?page=2&limit=2").json()

    assert body["total"] == 5 and body["page"] == 2 and body["limit"] == 2
    assert _names(body) == ["t2", "t1"]


def test_default_page_size(client, db, seed, as_user):
    as_user(seed.admin_id)
    for i in range(30):
        _log(db, minutes=i, meta={"title": f"t{i}"})

    body = client.get(f"{URL}?page=1").json()

    assert body["limit"] == 25 and len(body["data"]) == 25 and body["total"] == 30


def test_tied_timestamps_never_repeat_or_skip(client, db, seed, as_user):
    as_user(seed.admin_id)
    ids = {str(_log(db, ts=BASE, meta={"title": f"t{i}"}).id) for i in range(7)}

    seen = []
    for page in (1, 2, 3):
        seen += [r["id"] for r in client.get(f"{URL}?page={page}&limit=3").json()["data"]]

    assert len(seen) == 7 and set(seen) == ids


def test_search_matches_actor_and_stored_names(client, db, seed, as_user):
    as_user(seed.admin_id)
    _log(db, minutes=1, actor_name="Dana Levi", meta={"title": "a"})
    _log(db, minutes=2, meta={"title": "Linear Algebra notes"})
    _log(db, minutes=3, meta={"courseName": "אלגברה לינארית", "title": "b"})
    _log(db, minutes=4, action="rename", meta={"from": "old", "to": "Renamed exam"})
    _log(db, minutes=5, meta={"filename": "quiz_7.pdf", "title": "c"})
    _log(db, minutes=6, meta={"title": "unrelated"})

    def search(q):
        return _names(client.get(URL, params={"page": 1, "search": q}).json())

    assert search("dana") == ["a"]
    assert search("LINEAR") == ["Linear Algebra notes"]
    assert search("לינארית") == ["b"]
    assert search("renamed") == ["Renamed exam"]
    assert search("old") == ["Renamed exam"]
    assert search("quiz_7") == ["c"]
    assert search("  ") == _names(client.get(URL, params={"page": 1}).json())


def test_search_total_counts_matches_only(client, db, seed, as_user):
    as_user(seed.admin_id)
    for i in range(4):
        _log(db, minutes=i, meta={"title": f"match {i}"})
    _log(db, minutes=9, meta={"title": "other"})

    body = client.get(URL, params={"page": 1, "limit": 3, "search": "match"}).json()

    assert body["total"] == 4 and len(body["data"]) == 3


def test_like_wildcards_are_literal(client, db, seed, as_user):
    as_user(seed.admin_id)
    _log(db, minutes=1, meta={"title": "100% done"})
    _log(db, minutes=2, meta={"title": "1000 done"})
    _log(db, minutes=3, meta={"title": "a_b"})
    _log(db, minutes=4, meta={"title": "axb"})

    def search(q):
        return _names(client.get(URL, params={"page": 1, "search": q}).json())

    assert search("100%") == ["100% done"]
    assert search("a_b") == ["a_b"]


def test_filters_combine_with_paging(client, db, seed, as_user):
    as_user(seed.admin_id)
    _log(db, minutes=1, action="reject", actor_id=seed.admin_id, meta={"title": "mine rejected"})
    _log(db, minutes=2, action="approve", actor_id=seed.admin_id, meta={"title": "mine approved"})
    _log(db, minutes=3, action="reject", actor_id=seed.moderator_id, meta={"title": "theirs"})

    body = client.get(URL, params={"page": 1, "action": "reject", "actorId": str(seed.admin_id)}).json()

    assert body["total"] == 1 and _names(body) == ["mine rejected"]


def test_page_past_the_end_is_empty(client, db, seed, as_user):
    as_user(seed.admin_id)
    _log(db, meta={"title": "only"})

    body = client.get(f"{URL}?page=5&limit=10").json()

    assert body["data"] == [] and body["total"] == 1


def test_bad_params_are_rejected(client, seed, as_user):
    as_user(seed.admin_id)
    assert client.get(f"{URL}?page=0").status_code == 422
    assert client.get(f"{URL}?page=1&limit=101").status_code == 422
    assert client.get(f"{URL}?limit=201").status_code == 422
    assert client.get(URL, params={"page": 1, "search": "x" * 201}).status_code == 422


def test_students_cannot_read_the_audit_log(client, seed, as_user):
    as_user(seed.student_a_id)
    assert client.get(f"{URL}?page=1").status_code == 403
