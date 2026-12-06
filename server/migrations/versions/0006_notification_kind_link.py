"""Notification kind + link, and a comments opt-out (B4).

kind picks the template and the user setting that gates the email for a
notification; link is the in-app path the notification opens. Existing rows
become kind 'general' with no link.

IF NOT EXISTS because 0001_baseline runs create_all from the current models,
so a fresh database already has these columns by the time this runs.

Revision ID: 0006_notification_kind_link
Revises: 0005_material_fk_cascade
Create Date: 2026-12-06
"""
from alembic import op

revision = "0006_notification_kind_link"
down_revision = "0005_material_fk_cascade"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
        ALTER TABLE user_notifications
            ADD COLUMN IF NOT EXISTS kind VARCHAR NOT NULL DEFAULT 'general',
            ADD COLUMN IF NOT EXISTS link VARCHAR
    """)
    op.execute("ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS notify_comments BOOLEAN NOT NULL DEFAULT TRUE")


def downgrade() -> None:
    op.execute("ALTER TABLE user_settings DROP COLUMN IF EXISTS notify_comments")
    op.execute("""
        ALTER TABLE user_notifications
            DROP COLUMN IF EXISTS link,
            DROP COLUMN IF EXISTS kind
    """)
