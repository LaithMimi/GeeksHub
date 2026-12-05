"""Baseline: the schema as it existed before Alembic (created by create_all).

Safe on both a fresh database and the existing production database:
create_all(checkfirst=True) only creates tables that are missing, so on prod
this just records the baseline revision.

NOTE: this revision builds tables from the *current* models, so later
migrations that add columns must use IF NOT EXISTS (see 0002) to stay
compatible with a fresh database.

Revision ID: 0001_baseline
Revises:
Create Date: 2026-12-05
"""
from alembic import op
from sqlmodel import SQLModel

import models  # noqa: F401

revision = "0001_baseline"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    op.execute("CREATE EXTENSION IF NOT EXISTS vector")
    SQLModel.metadata.create_all(bind, checkfirst=True)
    # Formerly applied by hand with server/add_column.py.
    op.execute("ALTER TABLE users ADD COLUMN IF NOT EXISTS major_id UUID REFERENCES majors(id)")


def downgrade() -> None:
    raise RuntimeError("Refusing to drop the whole schema. Restore from a Neon backup instead.")
