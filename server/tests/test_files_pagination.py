"""GET /api/v1/files pagination must be stable.

The frontend (listFiles) walks every page until a short page. Without a total
ORDER BY, Postgres may order rows differently per query, so pages can repeat
or skip files. These tests pin the order: newest first, id as tie-breaker.
"""
import datetime

from models import Material


def _material(db, seed, title, created_at):
    m = Material(title=title, academic_year=1, material_year=2024, course_id=seed.course_id,
                 lecturer_id=seed.lecturer_id, type_id=seed.type_id,
                 uploader_id=seed.student_a_id, file_url=f"materials/{title}.pdf",
                 created_at=created_at)
    db.add(m)
    db.commit()
    db.refresh(m)
    return m


def _walk_pages(client, page_size):
    seen = []
    for page in range(1, 50):
        r = client.get(f"/api/v1/files?page={page}&page_size={page_size}")
        assert r.status_code == 200
        batch = r.json()
        seen.extend(item["id"] for item in batch)
        if len(batch) < page_size:
            return seen
    raise AssertionError("pagination never ended")


def test_pages_cover_every_file_exactly_once(client, db, seed, as_user):
    as_user(seed.student_a_id)
    base = datetime.datetime(2026, 1, 1, tzinfo=datetime.timezone.utc)
    # Several share a timestamp, the case where only the id tie-breaker keeps order.
    materials = [
        _material(db, seed, f"f{i}", base + datetime.timedelta(minutes=i // 3))
        for i in range(7)
    ]

    seen = _walk_pages(client, page_size=2)

    assert len(seen) == len(set(seen)), "a file appeared on two pages"
    assert set(seen) == {str(m.id) for m in materials}, "a file was skipped"


def test_files_are_newest_first_with_id_tie_break(client, db, seed, as_user):
    as_user(seed.student_a_id)
    base = datetime.datetime(2026, 1, 1, tzinfo=datetime.timezone.utc)
    old = _material(db, seed, "old", base)
    same_a = _material(db, seed, "same-a", base + datetime.timedelta(days=1))
    same_b = _material(db, seed, "same-b", base + datetime.timedelta(days=1))

    ids = [item["id"] for item in client.get("/api/v1/files?page_size=10").json()]

    tied = sorted([same_a.id, same_b.id])
    assert ids == [str(tied[0]), str(tied[1]), str(old.id)]
