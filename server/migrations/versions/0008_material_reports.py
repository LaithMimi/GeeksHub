"""Reports on a file (B3).

IF NOT EXISTS because 0001_baseline runs create_all from the current models,
so a fresh database already has this table by the time this runs.

Revision ID: 0008_material_reports
Revises: 0006_notification_kind_link
Create Date: 2026-12-06
"""
from alembic import op

revision = "0008_material_reports"
# Re-point at 0007_material_comments if B2 (#37) merges first.
down_revision = "0006_notification_kind_link"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
        CREATE TABLE IF NOT EXISTS material_reports (
            id UUID NOT NULL PRIMARY KEY,
            material_id UUID NOT NULL REFERENCES materials (id) ON DELETE CASCADE,
            reporter_id UUID REFERENCES users (id) ON DELETE SET NULL,
            reason VARCHAR NOT NULL,
            details VARCHAR,
            status VARCHAR NOT NULL,
            resolved_by UUID REFERENCES users (id) ON DELETE SET NULL,
            resolved_at TIMESTAMP WITHOUT TIME ZONE,
            resolution_note VARCHAR,
            created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL
        )
    """)
    op.execute("CREATE INDEX IF NOT EXISTS ix_material_reports_material_id ON material_reports (material_id)")
    op.execute("CREATE INDEX IF NOT EXISTS ix_material_reports_reporter_id ON material_reports (reporter_id)")
    op.execute("CREATE INDEX IF NOT EXISTS ix_material_reports_status ON material_reports (status)")
    op.execute("""
        CREATE UNIQUE INDEX IF NOT EXISTS uq_material_reports_open_per_reporter
            ON material_reports (reporter_id, material_id) WHERE status = 'open'
    """)


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS material_reports")
