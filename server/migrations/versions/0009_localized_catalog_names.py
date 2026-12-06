"""Hebrew and Arabic names for majors, courses and lecturers (C3).

IF NOT EXISTS because 0001_baseline runs create_all from the current models,
so a fresh database already has these columns by the time this runs.

Backfills the Hebrew names of the seven majors, matched on the English name
(case-insensitive). A major whose name doesn't match is left for an admin to
fill in; one that already has a Hebrew name is not overwritten.

Revision ID: 0009_localized_catalog_names
Revises: 0008_material_reports
Create Date: 2026-12-06
"""
import sqlalchemy as sa
from alembic import op

revision = "0009_localized_catalog_names"
down_revision = "0008_material_reports"
branch_labels = None
depends_on = None

TABLES = ("majors", "courses", "lecturers")

MAJOR_NAMES_HE = {
    "Software Engineering": "הנדסת תוכנה",
    "Electrical and Electronics Engineering": "הנדסת חשמל ואלקטרוניקה",
    "Industrial Engineering and Management": "הנדסת תעשייה וניהול",
    "Mechanical Engineering": "הנדסת מכונות",
    "Materials Engineering": "הנדסת חומרים",
    "Pharmaceutical Engineering": "הנדסה פרמצבטית",
    "Biotechnology Engineering": "הנדסת ביוטכנולוגיה",
}


def upgrade() -> None:
    for table in TABLES:
        op.execute(f"ALTER TABLE {table} ADD COLUMN IF NOT EXISTS name_he VARCHAR")
        op.execute(f"ALTER TABLE {table} ADD COLUMN IF NOT EXISTS name_ar VARCHAR")

    backfill = sa.text(
        "UPDATE majors SET name_he = :he WHERE lower(name) = lower(:en) AND name_he IS NULL"
    )
    for en, he in MAJOR_NAMES_HE.items():
        op.get_bind().execute(backfill, {"en": en, "he": he})


def downgrade() -> None:
    for table in TABLES:
        op.execute(f"ALTER TABLE {table} DROP COLUMN IF EXISTS name_ar")
        op.execute(f"ALTER TABLE {table} DROP COLUMN IF EXISTS name_he")
