"""Record when a file viewing session ended.

IF NOT EXISTS because 0001_baseline runs create_all from the current models,
so a fresh database already has this column by the time this runs.

Revision ID: 0012_viewer_session_ended_at
Revises: 0011_audit_log_keeps_actor
Create Date: 2026-12-15
"""
from alembic import op

revision = "0012_viewer_session_ended_at"
down_revision = "0011_audit_log_keeps_actor"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("ALTER TABLE file_viewing_sessions ADD COLUMN IF NOT EXISTS ended_at TIMESTAMP WITHOUT TIME ZONE")


def downgrade() -> None:
    op.execute("ALTER TABLE file_viewing_sessions DROP COLUMN IF EXISTS ended_at")
