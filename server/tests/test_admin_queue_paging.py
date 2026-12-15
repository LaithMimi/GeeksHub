"""GET /api/v1/admin/requests: server-side paging, search and order.

With `page` the endpoint returns {data, total, page, limit}; without it, the
legacy unpaged list (kept so an older frontend works during a split deploy).
"""
import datetime

from sqlmodel import select

from models import Course, FileRequest, Lecturer

BASE = datetime.datetime(2026, 1, 1, tzinfo=datetime.timezone.utc)
URL = "/api/v1/admin/requests"


def _request(db, seed, title, *, minutes=0, status="pending", user_id=None, course_id=None):
    req = FileRequest(
        user_id=user_id or seed.student_a_id, course_id=course_id or seed.course_id,
        type_id=seed.type_id, lecturer_id=seed.lecturer_id,
        title=title, academic_year=1, material_year=2025,
        file_url=f"pending_uploads/{title}.pdf", status=status,
        created_at=BASE + datetime.timedelta(minutes=minutes),
    )
    db.add(req); db.commit(); db.refresh(req)
    return req


def _titles(body):
    return [row["title"] for row in body["data"]]


def test_legacy_list_without_page(client, db, seed, as_user):
    as_user(seed.admin_id)
    _request(db, seed, "a")
    body = client.get(URL).json()
    assert isinstance(body, list) and [r["title"] for r in body] == ["a"]


def test_page_envelope_and_total(client, db, seed, as_user):
    as_user(seed.admin_id)
    for i in range(5):
        _request(db, seed, f"r{i}", minutes=i)

    body = client.get(f"{URL}?status=pending&page=2&limit=2").json()

    assert body["total"] == 5 and body["page"] == 2 and body["limit"] == 2
    assert _titles(body) == ["r2", "r3"]
    assert body["data"][0]["course_name"] == "Intro to SE"


def test_pending_oldest_first_history_newest_first(client, db, seed, as_user):
    as_user(seed.admin_id)
    _request(db, seed, "old", minutes=0)
    _request(db, seed, "new", minutes=5)
    _request(db, seed, "old-approved", minutes=0, status="approved")
    _request(db, seed, "new-approved", minutes=5, status="approved")

    assert _titles(client.get(f"{URL}?status=pending&page=1").json()) == ["old", "new"]
    assert _titles(client.get(f"{URL}?status=approved&page=1").json()) == ["new-approved", "old-approved"]
    assert _titles(client.get(f"{URL}?status=pending&page=1&order=desc").json()) == ["new", "old"]


def test_pages_cover_every_row_once_with_tied_timestamps(client, db, seed, as_user):
    as_user(seed.admin_id)
    ids = {str(_request(db, seed, f"t{i}", minutes=i // 3).id) for i in range(7)}

    seen = []
    for page in range(1, 5):
        seen += [r["id"] for r in client.get(f"{URL}?status=pending&page={page}&limit=2").json()["data"]]

    assert len(seen) == len(set(seen)) == 7
    assert set(seen) == ids


def test_search_matches_names_in_every_language(client, db, seed, as_user):
    as_user(seed.admin_id)
    course = db.exec(select(Course).where(Course.id == seed.course_id)).one()
    course.name_he = "מבוא להנדסת תוכנה"
    lecturer = db.exec(select(Lecturer).where(Lecturer.id == seed.lecturer_id)).one()
    lecturer.name_ar = "د. اختبار"
    db.add(course); db.add(lecturer); db.commit()

    _request(db, seed, "Midterm solutions")
    _request(db, seed, "Other course file", minutes=1, course_id=seed.other_course_id)

    def search(q):
        return _titles(client.get(URL, params={"status": "pending", "page": 1, "search": q}).json())

    assert search("midterm") == ["Midterm solutions"]          # title, case-insensitive
    assert search("הנדסת") == ["Midterm solutions"]            # Hebrew course name
    assert search("اختبار") == ["Midterm solutions", "Other course file"]  # Arabic lecturer name
    assert search("IE101") == ["Other course file"]            # course code
    assert search("Student A") == ["Midterm solutions", "Other course file"]  # uploader
    assert search("Lecture Slides") == ["Midterm solutions", "Other course file"]  # type
    assert search("   ") == ["Midterm solutions", "Other course file"]  # blank = no filter


def test_search_total_counts_matches_only(client, db, seed, as_user):
    as_user(seed.admin_id)
    for i in range(3):
        _request(db, seed, f"lab {i}", minutes=i)
    _request(db, seed, "exam", minutes=9)

    body = client.get(URL, params={"status": "pending", "page": 1, "limit": 2, "search": "lab"}).json()
    assert body["total"] == 3 and _titles(body) == ["lab 0", "lab 1"]


def test_search_wildcards_are_literal(client, db, seed, as_user):
    as_user(seed.admin_id)
    _request(db, seed, "100% done")
    _request(db, seed, "plain", minutes=1)

    def search(q):
        return _titles(client.get(URL, params={"status": "pending", "page": 1, "search": q}).json())

    assert search("%") == ["100% done"]
    assert search("_") == []
    assert search("\\") == []


def test_bad_params_rejected(client, seed, as_user):
    as_user(seed.admin_id)
    assert client.get(f"{URL}?status=archived").status_code == 422
    assert client.get(f"{URL}?page=0").status_code == 422
    assert client.get(f"{URL}?page=1&limit=101").status_code == 422
    assert client.get(f"{URL}?page=1&order=sideways").status_code == 422


def test_page_past_the_end_is_empty(client, db, seed, as_user):
    as_user(seed.admin_id)
    _request(db, seed, "only")
    body = client.get(f"{URL}?status=pending&page=3&limit=10").json()
    assert body["data"] == [] and body["total"] == 1


def test_students_cannot_page_the_queue(client, seed, as_user):
    as_user(seed.student_a_id)
    assert client.get(f"{URL}?page=1").status_code == 403
