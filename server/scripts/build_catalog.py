"""Turn the college timetable spreadsheet into a reviewed catalog JSON.

    python scripts/build_catalog.py <timetable.xlsx> data/catalog_2027.json

The timetable has one row per teaching slot (lecture, tutorial, lab, group),
so a course appears many times and across several sheets. This collapses the
rows to one entry per course code:

- name: the most common Hebrew name, with "- חלק א'/ב'" and "- שנתי" removed
  (the college splits a year-long course into parts under one code). English
  comes from data/catalog_translations.json, keyed by code.
- majors: every department named in the row's "מחלקה" cell ("הנדסת תוכנה +
  מדעי המחשב + תש"י" is one course shared by three majors), falling back to
  the sheet's own major. The home major is the first department of the most
  common cell, except that college-wide courses always live under General
  Studies.
- year / semester: the earliest year any row lists; the most common semester
  (summer = 3).
- lecturers: everyone teaching any row (lecturers, TAs, lab staff), with the
  translations file's aliases and skip list applied.

Master's-only rows ("תואר שני" without "+ראשון") are left out: the catalog's
years are undergraduate years.

Needs openpyxl, a dev-only dependency: pip install openpyxl.
Fails, listing what's missing, when a department, course or lecturer has no
mapping or translation, so nothing is imported half-translated.
"""
from __future__ import annotations

import json
import re
import sys
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from pathlib import Path
from typing import Iterable

TRANSLATIONS_PATH = Path(__file__).resolve().parents[1] / "data" / "catalog_translations.json"

# Department names as the timetable writes them -> major slugs.
DEPARTMENT_MAJORS: dict[str, tuple[str, ...]] = {
    "הנדסת תוכנה": ("software-engineering",),
    "תוכנה": ("software-engineering",),
    "מדעי המחשב": ("computer-science",),
    "מדעי מחשב": ("computer-science",),
    'תש"י': ("software-information-systems",),
    "אלקטרוניקה ומדעי המחשב": ("electronics-computer-science",),
    "הנדסת חשמל ואלקטרוניקה": ("electrical-electronics",),
    "חשמל ואלקטרוניקה": ("electrical-electronics",),
    "אלקטרוניקה": ("electrical-electronics",),
    "הנדסת חומרים": ("materials-engineering",),
    "חומרים": ("materials-engineering",),
    "תואר כפול": ("materials-engineering",),
    "הנדסת חומרים תואר כפול": ("materials-engineering",),
    "ביוטכנולוגיה": ("biotechnology-engineering",),
    "הנדסת ביוטכנולוגיה": ("biotechnology-engineering",),
    "הנדסת ביוטיכנולוגיה": ("biotechnology-engineering",),
    "פארמה": ("pharmaceutical-engineering",),
    "הנדסה פרמצבטית": ("pharmaceutical-engineering",),
    "הנדסת מכונות": ("mechanical-engineering",),
    "מכונות": ("mechanical-engineering",),
    "מכנות": ("mechanical-engineering",),
    "הנדסת תעשייה וניהול": ("industrial-engineering-management",),
    "תעשייה וניהול מדעי מחשב": ("industrial-engineering-management", "computer-science"),
    "יזמות טכנולוגית": ("technological-entrepreneurship",),
    "הנדסה אזרחית": ("civil-engineering",),
    "קורס כלל מכללתי": ("general-studies",),
    "אביב": (),  # the "Aviv" study track, not a department
}

# Used when a row's department cell is empty.
SHEET_MAJORS: dict[str, str] = {
    "כלליים": "general-studies",
    "קורסי שפה": "general-studies",
    "תוכנה": "software-engineering",
    'תוכנה מח"ר': "software-engineering",
    "תוכנה ומדעי המחשב אביב": "software-engineering",
    'תש"י': "software-information-systems",
    "תוכנה תואר שני": "software-engineering",
    "מדעי המחשב": "computer-science",
    "מדעי המחשב ערב": "computer-science",
    "חומרים": "materials-engineering",
    'תעו"נ': "industrial-engineering-management",
    'תעו"נ אביב': "industrial-engineering-management",
    'תעו"ן ערב': "industrial-engineering-management",
    "יזמות טכנולוגית": "technological-entrepreneurship",
    "אלקטרוניקה": "electrical-electronics",
    "אלק' ומד\"ח": "electronics-computer-science",
    "פרמצבטית וביוטכנולוגיה": "pharmaceutical-engineering",
    "מכונות": "mechanical-engineering",
    "אזרחית": "civil-engineering",
}

GENERAL_MAJOR = "general-studies"

YEARS = {"א": 1, "ב": 2, "ג": 3, "ד": 4, "ה": 5}
SEMESTERS = {"א": 1, "ב": 2, "קיץ": 3}

_PART_SUFFIX = re.compile(r"\s*[-–]?\s*(?:חלק\s*[אב]'?|שנתי)\s*$")


def clean(value) -> str:
    """Collapse whitespace and unify Hebrew gershayim/geresh with ASCII quotes."""
    if value is None:
        return ""
    text = str(value).replace("״", '"').replace("׳", "'")
    return " ".join(text.split())


def base_course_name(name: str) -> str:
    return _PART_SUFFIX.sub("", clean(name)).strip()


def parse_years(value: str) -> list[int]:
    value = clean(value)
    if value in ("", "כולם"):
        return [1]
    return [YEARS[t.strip()] for t in value.split("+") if t.strip()]


def parse_semesters(value: str) -> list[int]:
    value = clean(value)
    if not value:
        return []
    return [SEMESTERS[t.strip()] for t in value.split("+") if t.strip()]


def department_majors(cell: str) -> list[str]:
    """Majors named in a department cell, in order. Raises KeyError on an unknown department."""
    slugs: list[str] = []
    for token in clean(cell).split("+"):
        token = token.strip()
        if not token:
            continue
        for slug in DEPARTMENT_MAJORS[token]:
            if slug not in slugs:
                slugs.append(slug)
    return slugs


def is_masters_only(track: str) -> bool:
    track = clean(track)
    return "תואר שני" in track and "ראשון" not in track


@dataclass
class Row:
    sheet: str
    department: str
    track: str
    year: str
    semester: str
    code: str
    name: str
    lecturer: str


@dataclass
class _Acc:
    names: Counter = field(default_factory=Counter)
    cells: Counter = field(default_factory=Counter)  # department cell (as majors tuple) -> rows
    majors: list = field(default_factory=list)
    years: set = field(default_factory=set)
    semesters: Counter = field(default_factory=Counter)
    lecturers: set = field(default_factory=set)


class CatalogError(ValueError):
    pass


def build_catalog(rows: Iterable[Row], translations: dict) -> dict:
    skip = set(translations.get("lecturer_skip", []))
    aliases = translations.get("lecturer_aliases", {})
    acc: dict[str, _Acc] = defaultdict(_Acc)
    unknown_departments: set[str] = set()

    for row in rows:
        code = clean(row.code)
        if not code or is_masters_only(row.track):
            continue
        a = acc[code]
        a.names[base_course_name(row.name)] += 1
        try:
            majors = department_majors(row.department)
        except KeyError as exc:
            unknown_departments.add(exc.args[0])
            continue
        if not majors:
            majors = [SHEET_MAJORS[row.sheet]]
        a.cells[tuple(majors)] += 1
        for slug in majors:
            if slug not in a.majors:
                a.majors.append(slug)
        a.years.update(parse_years(row.year))
        for sem in parse_semesters(row.semester):
            a.semesters[sem] += 1
        lecturer = clean(row.lecturer)
        lecturer = aliases.get(lecturer, lecturer)
        if lecturer and lecturer not in skip:
            a.lecturers.add(lecturer)

    if unknown_departments:
        raise CatalogError(f"Unmapped departments: {sorted(unknown_departments)}")

    course_names = translations.get("courses", {})
    lecturer_names = translations.get("lecturers", {})
    missing_courses = sorted(c for c in acc if c not in course_names)
    missing_lecturers = sorted({l for a in acc.values() for l in a.lecturers} - set(lecturer_names))
    if missing_courses or missing_lecturers:
        raise CatalogError(
            f"Missing translations - courses: {missing_courses}; lecturers: {missing_lecturers}"
        )

    courses = []
    for code in sorted(acc):
        a = acc[code]
        # Most common semester; ties go to the earlier one.
        semester = min(a.semesters, key=lambda s: (-a.semesters[s], s)) if a.semesters else 1
        # College-wide courses live under General Studies even when a
        # department also lists them; otherwise the first department of the
        # most common department cell (ties go to the cell seen first).
        if GENERAL_MAJOR in a.majors:
            home = GENERAL_MAJOR
        else:
            home = a.cells.most_common(1)[0][0][0]
        courses.append({
            "code": code,
            "name": course_names[code],
            "name_he": a.names.most_common(1)[0][0],
            "year": min(a.years) if a.years else 1,
            "semester": semester,
            "home_major": home,
            "majors": sorted(a.majors),
            "lecturers": sorted(a.lecturers),
        })

    used_majors = sorted({m for c in courses for m in c["majors"]})
    used_lecturers = sorted({l for c in courses for l in c["lecturers"]})
    return {
        "majors": {slug: translations["majors"][slug] for slug in used_majors},
        "lecturers": {he: lecturer_names[he] for he in used_lecturers},
        "courses": courses,
    }


def read_rows(xlsx_path: Path) -> list[Row]:
    import openpyxl  # dev-only dependency

    wb = openpyxl.load_workbook(xlsx_path, read_only=True, data_only=True)
    rows: list[Row] = []
    for ws in wb.worksheets:
        values = list(ws.iter_rows(values_only=True))
        if not values:
            continue
        header = [clean(h) for h in values[0]]

        def col(name: str, prefix: bool = False) -> int:
            for i, h in enumerate(header):
                if h == name or (prefix and h.startswith(name)):
                    return i
            raise CatalogError(f"Sheet {ws.title!r} has no {name!r} column")

        i_dep, i_track, i_year = col("מחלקה"), col("מסלול"), col("שנת לימוד")
        i_sem, i_code, i_name, i_lect = col("סמסטר"), col("קוד"), col("נושא"), col("מרצה", prefix=True)
        for r in values[1:]:
            if r[i_code] is None:
                continue
            rows.append(Row(
                sheet=clean(ws.title), department=clean(r[i_dep]), track=clean(r[i_track]),
                year=clean(r[i_year]), semester=clean(r[i_sem]), code=clean(r[i_code]),
                name=clean(r[i_name]), lecturer=clean(r[i_lect]),
            ))
    return rows


def main(argv: list[str]) -> int:
    if len(argv) != 3:
        print(__doc__)
        return 2
    translations = json.loads(TRANSLATIONS_PATH.read_text(encoding="utf-8"))
    catalog = build_catalog(read_rows(Path(argv[1])), translations)
    catalog["source"] = Path(argv[1]).name
    Path(argv[2]).write_text(json.dumps(catalog, ensure_ascii=False, indent=1), encoding="utf-8")
    shared = sum(1 for c in catalog["courses"] if len(c["majors"]) > 1)
    print(f"{len(catalog['courses'])} courses ({shared} shared), "
          f"{len(catalog['lecturers'])} lecturers, {len(catalog['majors'])} majors -> {argv[2]}")
    return 0


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    raise SystemExit(main(sys.argv))
