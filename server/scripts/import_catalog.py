"""Import a catalog JSON (from build_catalog.py) into the database.

    cd server
    python scripts/import_catalog.py data/catalog_2027.json            # dry run
    python scripts/import_catalog.py data/catalog_2027.json --apply    # commit

Uses DATABASE_URL like the app. Safe to re-run: everything is matched and
nothing is deleted.

- Majors match on English name, slug or Hebrew name; missing ones are created.
- Lecturers match on Hebrew name, then English name (or the translations
  file's "existing" name, which is then renamed to the new English name).
- Courses match on code, the college's identity for a course. New courses are
  created under their home major. Existing ones keep their English name and
  home major (materials already hang off them) and get the Hebrew name,
  year and semester from the timetable.
- Every other major taking a course is linked through course_majors; every
  lecturer teaching it through course_lecturers. Existing links are kept, so
  lecturers of older materials stay attached.
"""
from __future__ import annotations

import json
import sys
from dataclasses import dataclass, field
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from sqlalchemy import func  # noqa: E402
from sqlmodel import Session, select  # noqa: E402

from models import Course, CourseLecturer, CourseMajor, Lecturer, Major  # noqa: E402


@dataclass
class ImportReport:
    majors_created: list[str] = field(default_factory=list)
    lecturers_created: int = 0
    lecturers_renamed: list[tuple[str, str]] = field(default_factory=list)
    courses_created: int = 0
    courses_updated: int = 0
    kept_english_names: list[tuple[str, str, str]] = field(default_factory=list)  # code, db, timetable
    kept_home_majors: list[str] = field(default_factory=list)
    major_links_added: int = 0
    lecturer_links_added: int = 0

    def summary(self) -> str:
        lines = [
            f"majors created: {len(self.majors_created)} {self.majors_created}",
            f"lecturers created: {self.lecturers_created}, renamed: {self.lecturers_renamed}",
            f"courses created: {self.courses_created}, updated: {self.courses_updated}",
            f"course-major links added: {self.major_links_added}",
            f"course-lecturer links added: {self.lecturer_links_added}",
        ]
        if self.kept_home_majors:
            lines.append(f"existing courses whose DB home major isn't in the timetable (kept): {self.kept_home_majors}")
        if self.kept_english_names:
            lines.append("existing English names kept (DB vs timetable translation):")
            lines += [f"  {code}: {db!r} vs {new!r}" for code, db, new in self.kept_english_names]
        return "\n".join(lines)


def _ci(column, value: str):
    return func.lower(column) == value.lower()


def _upsert_majors(session: Session, majors: dict, report: ImportReport) -> dict[str, Major]:
    by_slug: dict[str, Major] = {}
    for slug, names in majors.items():
        major = session.exec(
            select(Major).where(_ci(Major.name, names["en"]) | (Major.slug == slug) | (Major.name_he == names["he"]))
        ).first()
        if major is None:
            major = Major(name=names["en"], slug=slug, name_he=names["he"])
            session.add(major)
            report.majors_created.append(names["en"])
        elif not major.name_he:
            major.name_he = names["he"]
        by_slug[slug] = major
    session.flush()
    return by_slug


def _upsert_lecturers(session: Session, lecturers: dict, report: ImportReport) -> dict[str, Lecturer]:
    by_he: dict[str, Lecturer] = {}
    for he, info in lecturers.items():
        en = info["en"]
        lecturer = session.exec(select(Lecturer).where(Lecturer.name_he == he)).first()
        if lecturer is None:
            lecturer = session.exec(select(Lecturer).where(_ci(Lecturer.name, en))).first()
        if lecturer is None and info.get("existing"):
            lecturer = session.exec(select(Lecturer).where(Lecturer.name == info["existing"])).first()
            if lecturer is not None:
                clash = session.exec(select(Lecturer).where(_ci(Lecturer.name, en))).first()
                if clash is None:
                    report.lecturers_renamed.append((lecturer.name, en))
                    lecturer.name = en
        if lecturer is None:
            lecturer = Lecturer(name=en, name_he=he)
            session.add(lecturer)
            report.lecturers_created += 1
        elif not lecturer.name_he:
            lecturer.name_he = he
        by_he[he] = lecturer
    session.flush()
    return by_he


def import_catalog(session: Session, catalog: dict) -> ImportReport:
    """Apply the catalog inside the caller's transaction; the caller commits or rolls back."""
    report = ImportReport()
    majors = _upsert_majors(session, catalog["majors"], report)
    lecturers = _upsert_lecturers(session, catalog["lecturers"], report)

    existing_major_links = {
        (row.course_code, row.major_id) for row in session.exec(select(CourseMajor)).all()
    }
    existing_lecturer_links = {
        (row.course_id, row.lecturer_id) for row in session.exec(select(CourseLecturer)).all()
    }

    for entry in catalog["courses"]:
        major_ids = {majors[slug].id for slug in entry["majors"]}
        course = session.exec(select(Course).where(Course.code == entry["code"])).first()
        if course is None:
            course = Course(
                code=entry["code"], name=entry["name"], name_he=entry["name_he"],
                major_id=majors[entry["home_major"]].id,
                year_id=entry["year"], semester=entry["semester"],
            )
            session.add(course)
            session.flush()
            report.courses_created += 1
        else:
            if course.name != entry["name"]:
                report.kept_english_names.append((course.code, course.name, entry["name"]))
            if course.major_id not in major_ids:
                report.kept_home_majors.append(course.code)
            course.name_he = entry["name_he"]
            course.year_id = entry["year"]
            course.semester = entry["semester"]
            report.courses_updated += 1

        for major_id in sorted(major_ids - {course.major_id}, key=str):
            if (course.code, major_id) not in existing_major_links:
                session.add(CourseMajor(course_code=course.code, major_id=major_id))
                existing_major_links.add((course.code, major_id))
                report.major_links_added += 1

        for he in entry["lecturers"]:
            lecturer_id = lecturers[he].id
            if (course.id, lecturer_id) not in existing_lecturer_links:
                session.add(CourseLecturer(course_id=course.id, lecturer_id=lecturer_id))
                existing_lecturer_links.add((course.id, lecturer_id))
                report.lecturer_links_added += 1

    session.flush()
    return report


def main(argv: list[str]) -> int:
    args = [a for a in argv[1:] if not a.startswith("--")]
    if len(args) != 1:
        print(__doc__)
        return 2
    apply = "--apply" in argv
    catalog = json.loads(Path(args[0]).read_text(encoding="utf-8"))

    from database import engine

    print(f"Database: {engine.url.host}/{engine.url.database} ({'APPLY' if apply else 'dry run'})")
    with Session(engine) as session:
        report = import_catalog(session, catalog)
        print(report.summary())
        if apply:
            session.commit()
            print("Committed.")
        else:
            session.rollback()
            print("Dry run: rolled back. Re-run with --apply to commit.")
    return 0


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    raise SystemExit(main(sys.argv))
