"""C3: Hebrew and Arabic names for majors, courses and lecturers.

Covers saving the translations through the admin directory endpoints (blank
means none, a field left out of an update keeps its value, null clears it),
the read endpoints returning them, course search in any language, the
denormalized name fields, and notifications naming the course in the
recipient's language.
"""
import pytest
from sqlmodel import select

from models import Course, Lecturer, Major, UserNotification, UserSettings


@pytest.fixture(autouse=True)
def _no_email(monkeypatch):
    for k in ("RESEND_API_KEY", "EMAIL_FROM", "EMAIL_TOKEN_SECRET"):
        monkeypatch.delenv(k, raising=False)


def _translate_course(db, seed, he="מבוא להנדסת תוכנה", ar="مقدمة في هندسة البرمجيات"):
    c = db.get(Course, seed.course_id)
    c.name_he, c.name_ar = he, ar
    db.add(c); db.commit()


# --- Saving translations -----------------------------------------------------

def test_create_major_with_translations(client, seed, as_user, db):
    as_user(seed.admin_id)
    r = client.post("/api/v1/directory/majors",
                    json={"name": "Physics", "nameHe": " פיזיקה ", "nameAr": ""})
    assert r.status_code == 201, r.text
    m = db.get(Major, r.json()["id"])
    assert (m.name_he, m.name_ar) == ("פיזיקה", None)  # trimmed; blank = none


def test_major_update_keeps_left_out_fields_and_clears_null(client, seed, as_user, db):
    major = db.get(Major, seed.major_id)
    major.name_he, major.name_ar = "הנדסת תוכנה", "هندسة البرمجيات"
    db.add(major); db.commit()
    as_user(seed.admin_id)

    r = client.put(f"/api/v1/directory/majors/{seed.major_id}", json={"name": "Software Engineering"})
    assert r.status_code == 200, r.text
    db.expire_all()
    assert (db.get(Major, seed.major_id).name_he, db.get(Major, seed.major_id).name_ar) == \
        ("הנדסת תוכנה", "هندسة البرمجيات")

    r = client.put(f"/api/v1/directory/majors/{seed.major_id}",
                   json={"name": "Software Engineering", "nameHe": None})
    assert r.status_code == 200, r.text
    db.expire_all()
    assert db.get(Major, seed.major_id).name_he is None
    assert db.get(Major, seed.major_id).name_ar == "هندسة البرمجيات"


def test_create_and_update_lecturer_translations(client, seed, as_user, db):
    as_user(seed.admin_id)
    r = client.post("/api/v1/directory/lecturers", json={"name": "Dr. Cohen", "nameHe": "ד\"ר כהן"})
    assert r.status_code == 201, r.text
    lid = r.json()["id"]
    r = client.put(f"/api/v1/directory/lecturers/{lid}", json={"name": "Dr. Cohen", "nameAr": "د. كوهين"})
    assert r.status_code == 200, r.text
    db.expire_all()
    lec = db.get(Lecturer, lid)
    assert (lec.name_he, lec.name_ar) == ("ד\"ר כהן", "د. كوهين")

    listed = {x["id"]: x for x in client.get("/api/v1/directory/lecturers").json()}
    assert listed[lid]["name_he"] == "ד\"ר כהן"


def test_create_and_patch_course_translations(client, seed, as_user, db):
    as_user(seed.admin_id)
    r = client.post("/api/v1/directory/courses", json={
        "code": "SE202", "name": "Data Structures", "nameHe": "מבני נתונים",
        "majorId": str(seed.major_id), "yearId": 2, "semester": 1,
        "lecturerIds": [str(seed.lecturer_id)],
    })
    assert r.status_code == 201, r.text
    cid = r.json()["id"]
    assert r.json()["name_he"] == "מבני נתונים"

    # A partial update that doesn't mention the translations leaves them alone.
    assert client.put(f"/api/v1/directory/courses/{cid}", json={"semester": 2}).status_code == 200
    r = client.put(f"/api/v1/directory/courses/{cid}", json={"nameAr": "هياكل البيانات"})
    assert r.status_code == 200, r.text
    db.expire_all()
    c = db.get(Course, cid)
    assert (c.name_he, c.name_ar, c.semester) == ("מבני נתונים", "هياكل البيانات", 2)


def test_translation_too_long_is_rejected(client, seed, as_user):
    as_user(seed.admin_id)
    r = client.post("/api/v1/directory/majors", json={"name": "Physics", "nameHe": "א" * 201})
    assert r.status_code == 422


def test_student_cannot_set_translations(client, seed, as_user):
    as_user(seed.student_a_id)
    r = client.put(f"/api/v1/directory/majors/{seed.major_id}", json={"name": "X", "nameHe": "Y"})
    assert r.status_code == 403


# --- Reading them back -------------------------------------------------------

def test_catalog_endpoints_return_translations(client, seed, as_user, db):
    _translate_course(db, seed)
    major = db.get(Major, seed.major_id)
    major.name_he = "הנדסת תוכנה"
    db.add(major); db.commit()
    as_user(seed.student_a_id)

    majors = {m["id"]: m for m in client.get("/api/v1/majors").json()}
    assert majors[str(seed.major_id)]["name_he"] == "הנדסת תוכנה"
    assert majors[str(seed.major_id)]["name_ar"] is None

    course = client.get(f"/api/v1/courses/{seed.course_id}").json()
    assert (course["name_he"], course["name_ar"]) == ("מבוא להנדסת תוכנה", "مقدمة في هندسة البرمجيات")


@pytest.mark.parametrize("query", ["מבוא", "البرمجيات", "intro to se", "SE101"])
def test_course_search_matches_any_language(client, seed, as_user, db, query):
    _translate_course(db, seed)
    as_user(seed.student_a_id)
    r = client.get("/api/v1/courses", params={"query": query})
    assert r.status_code == 200
    assert [c["id"] for c in r.json()] == [str(seed.course_id)]


def test_untranslated_course_still_found_by_english_name(client, seed, as_user):
    as_user(seed.student_a_id)
    r = client.get("/api/v1/courses", params={"query": "Intro to SE"})
    assert [c["id"] for c in r.json()] == [str(seed.course_id)]


def test_user_directory_carries_major_translations(client, seed, as_user, db):
    major = db.get(Major, seed.major_id)
    major.name_ar = "هندسة البرمجيات"
    db.add(major); db.commit()
    as_user(seed.moderator_id)
    r = client.get("/api/v1/directory/users")
    assert r.status_code == 200, r.text
    row = next(u for u in r.json() if u["id"] == str(seed.student_a_id))
    assert row["major_name_ar"] == "هندسة البرمجيات"
    assert row["major_name_he"] is None


# --- Notifications -----------------------------------------------------------

@pytest.mark.parametrize("language,expected", [
    ("he", "מבוא להנדסת תוכנה"),
    ("ar", "مقدمة في هندسة البرمجيات"),
    ("en", "Intro to SE"),
])
def test_request_broadcast_names_course_in_recipient_language(client, seed, as_user, db, language, expected):
    _translate_course(db, seed)
    db.add(UserSettings(user_id=seed.student_b_id, language=language, default_year_id=1)); db.commit()
    as_user(seed.student_a_id)
    r = client.post(f"/api/v1/courses/{seed.course_id}/request-files", json={"typeId": None})
    assert r.status_code == 200, r.text
    db.expire_all()
    [n] = db.exec(select(UserNotification).where(UserNotification.user_id == seed.student_b_id)).all()
    assert expected in n.message


def test_missing_translation_falls_back_to_english(client, seed, as_user, db):
    db.add(UserSettings(user_id=seed.student_b_id, language="he", default_year_id=1)); db.commit()
    as_user(seed.student_a_id)
    client.post(f"/api/v1/courses/{seed.course_id}/request-files", json={"typeId": None})
    db.expire_all()
    [n] = db.exec(select(UserNotification).where(UserNotification.user_id == seed.student_b_id)).all()
    assert "Intro to SE" in n.message
