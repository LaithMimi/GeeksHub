"""Subscription flag on users: gates AI features.

Granted by moderators for now; a payment webhook will set it later.
IF NOT EXISTS because 0001_baseline runs create_all from the current models,
so a fresh database already has the column by the time this runs.

Revision ID: 0004_user_subscription
Revises: 0003_seed_material_types
Create Date: 2026-12-05
"""
from alembic import op

revision = "0004_user_subscription"
down_revision = "0003_seed_material_types"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("ALTER TABLE users ADD COLUMN IF NOT EXISTS is_subscribed BOOLEAN NOT NULL DEFAULT FALSE")


def downgrade() -> None:
    op.execute("ALTER TABLE users DROP COLUMN IF EXISTS is_subscribed")
