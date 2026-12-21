"""Courses shared across majors: course_majors junction keyed by course code.

A course keeps its home major in courses.major_id; each additional major that
takes it gets a row here. The FK targets courses.code (unique), so renaming a
code cascades and deleting a course removes its links.

IF NOT EXISTS because 0001_baseline runs create_all from the current models,
so a fresh database already has this table by the time this runs.

Revision ID: 0013_course_majors
Revises: 0012_viewer_session_ended_at
Create Date: 2026-12-21
"""
from alembic import op

revision = "0013_course_majors"
down_revision = "0012_viewer_session_ended_at"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
        CREATE TABLE IF NOT EXISTS course_majors (
            course_code VARCHAR NOT NULL
                REFERENCES courses (code) ON UPDATE CASCADE ON DELETE CASCADE,
            major_id UUID NOT NULL REFERENCES majors (id) ON DELETE CASCADE,
            PRIMARY KEY (course_code, major_id)
        )
    """)
    op.execute("CREATE INDEX IF NOT EXISTS ix_course_majors_major_id ON course_majors (major_id)")


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS course_majors")
