"""Comments / Q&A on a file (B2).

IF NOT EXISTS because 0001_baseline runs create_all from the current models,
so a fresh database already has this table by the time this runs.

Revision ID: 0007_material_comments
Revises: 0006_notification_kind_link
Create Date: 2026-12-06
"""
from alembic import op

revision = "0007_material_comments"
down_revision = "0006_notification_kind_link"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
        CREATE TABLE IF NOT EXISTS material_comments (
            id UUID NOT NULL PRIMARY KEY,
            material_id UUID NOT NULL REFERENCES materials (id) ON DELETE CASCADE,
            user_id UUID REFERENCES users (id) ON DELETE SET NULL,
            parent_id UUID REFERENCES material_comments (id) ON DELETE CASCADE,
            body VARCHAR NOT NULL,
            created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
            edited_at TIMESTAMP WITHOUT TIME ZONE,
            deleted_at TIMESTAMP WITHOUT TIME ZONE
        )
    """)
    op.execute("CREATE INDEX IF NOT EXISTS ix_material_comments_material_id ON material_comments (material_id)")
    op.execute("CREATE INDEX IF NOT EXISTS ix_material_comments_user_id ON material_comments (user_id)")
    op.execute("CREATE INDEX IF NOT EXISTS ix_material_comments_parent_id ON material_comments (parent_id)")


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS material_comments")
