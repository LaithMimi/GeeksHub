"""Admin flag for courses with no assigned lecturer (students can't upload to them)."""
from models import CourseLecturer

URL = "/api/v1/directory/courses/unstaffed"


def test_lists_only_courses_without_lecturers(client, seed, db, as_user):
    db.add(CourseLecturer(course_id=seed.course_id, lecturer_id=seed.lecturer_id))
    db.commit()
    as_user(seed.admin_id)

    r = client.get(URL)

    assert r.status_code == 200
    ids = {c["id"] for c in r.json()}
    assert str(seed.other_course_id) in ids
    assert str(seed.course_id) not in ids


def test_unstaffed_course_disappears_once_a_lecturer_is_assigned(client, seed, as_user):
    as_user(seed.admin_id)
    assert str(seed.course_id) in {c["id"] for c in client.get(URL).json()}

    r = client.post(f"/api/v1/directory/lecturers/{seed.lecturer_id}/courses/{seed.course_id}")
    assert r.status_code == 201

    assert str(seed.course_id) not in {c["id"] for c in client.get(URL).json()}


def test_students_cannot_see_the_list(client, seed, as_user):
    as_user(seed.student_a_id)
    assert client.get(URL).status_code == 403
