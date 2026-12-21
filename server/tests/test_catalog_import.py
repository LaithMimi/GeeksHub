"""Timetable -> catalog: the builder's classification, the importer, and shared courses in the API."""
import pytest
from sqlmodel import select

from models import Course, CourseLecturer, CourseMajor, Lecturer, Major
from scripts.build_catalog import CatalogError, Row, build_catalog
from scripts.import_catalog import import_catalog

TRANSLATIONS = {
    "majors": {
        "software-engineering": {"en": "Software Engineering", "he": "הנדסת תוכנה"},
        "computer-science": {"en": "Computer Science", "he": "מדעי המחשב"},
        "industrial-engineering-management": {"en": "Industrial Engineering and Management", "he": "הנדסת תעשייה וניהול"},
        "general-studies": {"en": "General Studies", "he": "לימודים כלליים"},
    },
    "courses": {"10017": "Calculus 1", "30010": "Probability", "90023": "English – Basic", "99999": "Thesis"},
    "lecturer_skip": ["ללא מרצה"],
    "lecturer_aliases": {"טרייטל נוח": "טרייטל נח"},
    "lecturers": {
        "כהן אמיר": {"en": "Amir Cohen"},
        "טרייטל נח": {"en": "Noah Treitel"},
        "לבובסקי יורה": {"en": "Yura Lvovsky", "existing": "Yora"},
    },
}


def row(code="10017", name='חדו"א 1', department='הנדסת תוכנה + מדעי המחשב', sheet="תוכנה",
        track="", year="א", semester="א", lecturer="כהן אמיר"):
    return Row(sheet=sheet, department=department, track=track, year=year, semester=semester,
               code=code, name=name, lecturer=lecturer)


def courses_by_code(catalog):
    return {c["code"]: c for c in catalog["courses"]}


# --- builder ---------------------------------------------------------------

def test_rows_collapse_to_one_course_per_code_with_parts_merged():
    catalog = build_catalog([
        row(name="חדו\"א 1 - חלק א'", semester="א"),
        row(name="חדו\"א 1 - חלק ב'", semester="ב", lecturer="טרייטל נוח"),
        row(name='חדו"א 1', semester="ב", year="ב"),
    ], TRANSLATIONS)

    [course] = catalog["courses"]
    assert course["name_he"] == 'חדו"א 1'
    assert course["name"] == "Calculus 1"
    assert course["year"] == 1                      # earliest year listed
    assert course["semester"] == 2                  # most common semester
    assert course["lecturers"] == ["טרייטל נח", "כהן אמיר"]  # alias applied


def test_shared_course_lists_every_department_and_homes_at_the_first():
    course = courses_by_code(build_catalog([row()], TRANSLATIONS))["10017"]
    assert course["majors"] == ["computer-science", "software-engineering"]
    assert course["home_major"] == "software-engineering"


def test_home_is_the_first_department_of_the_most_common_cell():
    se_cs = 'הנדסת תוכנה + מדעי המחשב'
    cs_se = 'מדעי המחשב + הנדסת תוכנה'
    course = build_catalog(
        [row(department=se_cs)] * 2 + [row(department="הנדסת תוכנה")] * 2 + [row(department=cs_se)] * 3,
        TRANSLATIONS,
    )["courses"][0]
    # Software Engineering leads 4 rows, but the modal cell starts with Computer Science.
    assert course["home_major"] == "computer-science"


def test_college_wide_course_homes_in_general_studies():
    course = courses_by_code(build_catalog([
        row(code="90023", name="אנגלית - בסיסי - חלק א'", department="הנדסת תעשייה וניהול"),
        row(code="90023", name="אנגלית - בסיסי", department="קורס כלל מכללתי"),
    ], TRANSLATIONS))["90023"]
    assert course["home_major"] == "general-studies"
    assert course["name_he"] == "אנגלית - בסיסי"


def test_empty_department_falls_back_to_the_sheet_major():
    course = courses_by_code(build_catalog([row(code="30010", department="", sheet='תעו"נ')], TRANSLATIONS))["30010"]
    assert course["majors"] == ["industrial-engineering-management"]


def test_masters_only_rows_and_placeholder_lecturers_are_dropped():
    catalog = build_catalog([
        row(code="99999", track="תואר שני - בחירה"),
        row(lecturer="ללא מרצה"),
    ], TRANSLATIONS)
    assert [c["code"] for c in catalog["courses"]] == ["10017"]
    assert catalog["courses"][0]["lecturers"] == []


def test_masters_rows_open_to_undergrads_are_kept():
    catalog = build_catalog([row(code="99999", track="תואר שני (+ראשון) - בחירה")], TRANSLATIONS)
    assert [c["code"] for c in catalog["courses"]] == ["99999"]


def test_summer_semester_and_all_years():
    course = build_catalog([row(year="כולם", semester="קיץ")], TRANSLATIONS)["courses"][0]
    assert (course["year"], course["semester"]) == (1, 3)


def test_missing_translation_fails_loudly():
    with pytest.raises(CatalogError, match="12345"):
        build_catalog([row(code="12345")], TRANSLATIONS)
    with pytest.raises(CatalogError, match="מרצה חדש"):
        build_catalog([row(lecturer="מרצה חדש")], TRANSLATIONS)


def test_unknown_department_fails_loudly():
    with pytest.raises(CatalogError, match="הנדסת חלל"):
        build_catalog([row(department="הנדסת חלל")], TRANSLATIONS)


# --- importer --------------------------------------------------------------

CATALOG = {
    "majors": {
        "software-engineering": {"en": "Software Engineering", "he": "הנדסת תוכנה"},
        "computer-science": {"en": "Computer Science", "he": "מדעי המחשב"},
    },
    "lecturers": {
        "כהן אמיר": {"en": "Amir Cohen"},
        "לבובסקי יורה": {"en": "Yura Lvovsky", "existing": "Yora"},
    },
    "courses": [
        {"code": "SE101", "name": "Introduction to Software Engineering", "name_he": "מבוא להנדסת תוכנה",
         "year": 2, "semester": 3, "home_major": "computer-science",
         "majors": ["computer-science", "software-engineering"], "lecturers": ["כהן אמיר"]},
        {"code": "10017", "name": "Calculus 1", "name_he": 'חדו"א 1', "year": 1, "semester": 1,
         "home_major": "software-engineering", "majors": ["computer-science", "software-engineering"],
         "lecturers": ["כהן אמיר", "לבובסקי יורה"]},
    ],
}


def test_import_creates_and_links(db, seed):
    db.add(Lecturer(name="Yora")); db.commit()

    report = import_catalog(db, CATALOG)
    db.commit()

    cs = db.exec(select(Major).where(Major.name == "Computer Science")).one()
    se = db.get(Major, seed.major_id)
    assert report.majors_created == ["Computer Science"]
    assert se.name_he == "הנדסת תוכנה"

    calc = db.exec(select(Course).where(Course.code == "10017")).one()
    assert (calc.name, calc.name_he, calc.major_id) == ("Calculus 1", 'חדו"א 1', se.id)
    assert db.exec(select(CourseMajor.major_id).where(CourseMajor.course_code == "10017")).all() == [cs.id]

    yura = db.exec(select(Lecturer).where(Lecturer.name_he == "לבובסקי יורה")).one()
    assert yura.name == "Yura Lvovsky"           # existing "Yora" renamed, not duplicated
    assert report.lecturers_renamed == [("Yora", "Yura Lvovsky")]
    assert db.exec(select(Lecturer).where(Lecturer.name == "Yora")).first() is None
    linked = set(db.exec(select(CourseLecturer.lecturer_id).where(CourseLecturer.course_id == calc.id)).all())
    assert yura.id in linked and len(linked) == 2


def test_import_keeps_existing_course_identity_but_refreshes_timetable_fields(db, seed):
    import_catalog(db, CATALOG)
    db.commit()

    existing = db.get(Course, seed.course_id)            # SE101, home = Software Engineering
    assert existing.name == "Intro to SE"                 # English name kept
    assert existing.major_id == seed.major_id             # home major kept, CS linked instead
    assert (existing.name_he, existing.year_id, existing.semester) == ("מבוא להנדסת תוכנה", 2, 3)
    cs = db.exec(select(Major).where(Major.name == "Computer Science")).one()
    assert db.exec(select(CourseMajor.major_id).where(CourseMajor.course_code == "SE101")).all() == [cs.id]


def test_import_is_idempotent(db, seed):
    import_catalog(db, CATALOG)
    db.commit()
    counts = [len(db.exec(select(m)).all()) for m in (Major, Course, Lecturer, CourseMajor, CourseLecturer)]

    report = import_catalog(db, CATALOG)
    db.commit()

    assert [len(db.exec(select(m)).all()) for m in (Major, Course, Lecturer, CourseMajor, CourseLecturer)] == counts
    assert (report.courses_created, report.lecturers_created, report.majors_created) == (0, 0, [])
    assert (report.major_links_added, report.lecturer_links_added) == (0, 0)


def test_import_keeps_existing_lecturer_links(db, seed):
    db.add(CourseLecturer(course_id=seed.course_id, lecturer_id=seed.lecturer_id)); db.commit()
    import_catalog(db, CATALOG)
    db.commit()
    linked = set(db.exec(select(CourseLecturer.lecturer_id).where(CourseLecturer.course_id == seed.course_id)).all())
    assert seed.lecturer_id in linked and len(linked) == 2


# --- shared courses in the API ---------------------------------------------

def share(db, course_id, major_id):
    db.add(CourseMajor(course_code=db.get(Course, course_id).code, major_id=major_id))
    db.commit()


def test_course_search_by_major_includes_shared_courses(client, seed, db, as_user):
    share(db, seed.other_course_id, seed.major_id)
    as_user(seed.student_a_id)

    ids = {c["id"] for c in client.get(f"/api/v1/courses?major_id={seed.major_id}").json()}
    assert ids == {str(seed.course_id), str(seed.other_course_id)}

    # The other major still sees only its own course.
    other = {c["id"] for c in client.get(f"/api/v1/courses?major_id={seed.other_major_id}").json()}
    assert other == {str(seed.other_course_id)}


def test_major_course_count_includes_shared_courses(client, seed, db, as_user):
    share(db, seed.other_course_id, seed.major_id)
    as_user(seed.admin_id)

    counts = {m["id"]: m["course_count"] for m in client.get("/api/v1/directory/majors").json()}
    assert counts[str(seed.major_id)] == 2
    assert counts[str(seed.other_major_id)] == 1


def test_shared_links_follow_code_renames_and_course_deletes(client, seed, db, as_user):
    share(db, seed.other_course_id, seed.major_id)
    as_user(seed.admin_id)

    assert client.put(f"/api/v1/directory/courses/{seed.other_course_id}", json={"code": "IE102"}).status_code == 200
    db.expire_all()
    assert db.exec(select(CourseMajor.course_code)).all() == ["IE102"]

    assert client.delete(f"/api/v1/directory/courses/{seed.other_course_id}").status_code == 204
    db.expire_all()
    assert db.exec(select(CourseMajor)).all() == []


def test_deleting_a_major_drops_only_its_shared_links(client, seed, db, as_user):
    extra = Major(name="Computer Science", slug="computer-science"); db.add(extra); db.commit()
    share(db, seed.course_id, extra.id)
    as_user(seed.admin_id)

    assert client.delete(f"/api/v1/directory/majors/{extra.id}").status_code == 204
    db.expire_all()
    assert db.get(Course, seed.course_id) is not None
    assert db.exec(select(CourseMajor)).all() == []
