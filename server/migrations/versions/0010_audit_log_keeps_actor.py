"""Audit entries outlive their actor.

audit_logs.actor_id becomes nullable with ON DELETE SET NULL, so deleting a
staff account keeps the record of what they did (actor_name stays).

IF EXISTS on the constraint drop because 0001_baseline runs create_all from the
current models, so a fresh database may already have the new shape.

Revision ID: 0010_audit_log_keeps_actor
Revises: 0009_localized_catalog_names
Create Date: 2026-12-13
"""
from alembic import op

revision = "0010_audit_log_keeps_actor"
down_revision = "0009_localized_catalog_names"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("ALTER TABLE audit_logs ALTER COLUMN actor_id DROP NOT NULL")
    op.execute("ALTER TABLE audit_logs DROP CONSTRAINT IF EXISTS audit_logs_actor_id_fkey")
    op.execute("""
        ALTER TABLE audit_logs
            ADD CONSTRAINT audit_logs_actor_id_fkey
            FOREIGN KEY (actor_id) REFERENCES users (id) ON DELETE SET NULL
    """)


def downgrade() -> None:
    # Orphaned rows can't satisfy NOT NULL again; drop them before restoring it.
    op.execute("DELETE FROM audit_logs WHERE actor_id IS NULL")
    op.execute("ALTER TABLE audit_logs DROP CONSTRAINT IF EXISTS audit_logs_actor_id_fkey")
    op.execute("""
        ALTER TABLE audit_logs
            ADD CONSTRAINT audit_logs_actor_id_fkey
            FOREIGN KEY (actor_id) REFERENCES users (id)
    """)
    op.execute("ALTER TABLE audit_logs ALTER COLUMN actor_id SET NOT NULL")
