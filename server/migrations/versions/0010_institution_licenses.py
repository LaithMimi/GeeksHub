"""Institution-wide AI licenses and per-user monthly AI usage.

IF NOT EXISTS because 0001_baseline runs create_all from the current models,
so a fresh database already has these tables by the time this runs.

Revision ID: 0010_institution_licenses
Revises: 0009_localized_catalog_names
Create Date: 2026-12-13
"""
from alembic import op

revision = "0010_institution_licenses"
down_revision = "0009_localized_catalog_names"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
        CREATE TABLE IF NOT EXISTS institution_licenses (
            id UUID NOT NULL PRIMARY KEY,
            name VARCHAR NOT NULL,
            email_domain VARCHAR NOT NULL,
            starts_on DATE NOT NULL,
            ends_on DATE NOT NULL,
            monthly_ai_quota INTEGER,
            created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL
        )
    """)
    op.execute("CREATE INDEX IF NOT EXISTS ix_institution_licenses_email_domain ON institution_licenses (email_domain)")
    op.execute("""
        CREATE TABLE IF NOT EXISTS ai_usage (
            user_id UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
            month DATE NOT NULL,
            messages INTEGER NOT NULL,
            PRIMARY KEY (user_id, month)
        )
    """)


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS ai_usage")
    op.execute("DROP TABLE IF EXISTS institution_licenses")
