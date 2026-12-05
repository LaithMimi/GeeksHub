"""Seed the material types (no admin UI creates them; formerly seed.py).

Only inserts when the table is empty, so existing databases are untouched.

Revision ID: 0003_seed_material_types
Revises: 0002_material_embedding_status
Create Date: 2026-12-05
"""
from alembic import op

revision = "0003_seed_material_types"
down_revision = "0002_material_embedding_status"
branch_labels = None
depends_on = None

TYPES = ["Summary", "Exam", "Lecture Notes", "Slides", "Homework"]


def upgrade() -> None:
    values = ", ".join(f"(gen_random_uuid(), '{t}')" for t in TYPES)
    op.execute(f"""
        INSERT INTO material_types (id, display_name)
        SELECT * FROM (VALUES {values}) AS v(id, display_name)
        WHERE NOT EXISTS (SELECT 1 FROM material_types)
    """)


def downgrade() -> None:
    pass  # never delete material types that materials may reference
