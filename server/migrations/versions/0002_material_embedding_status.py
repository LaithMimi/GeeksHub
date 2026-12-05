"""Track RAG embedding jobs on materials (PRA-009).

Backfills existing rows: materials that already have chunks -> 'done',
the rest -> 'failed' so the retry job (startup / POST /admin/embeddings/retry)
picks them up. Scanned PDFs with no text end up as 'empty' after one retry.

Revision ID: 0002_material_embedding_status
Revises: 0001_baseline
Create Date: 2026-12-05
"""
from alembic import op

revision = "0002_material_embedding_status"
down_revision = "0001_baseline"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
        ALTER TABLE materials
            ADD COLUMN IF NOT EXISTS embedding_status VARCHAR NOT NULL DEFAULT 'pending',
            ADD COLUMN IF NOT EXISTS embedding_attempts INTEGER NOT NULL DEFAULT 0,
            ADD COLUMN IF NOT EXISTS embedding_error VARCHAR,
            ADD COLUMN IF NOT EXISTS embedding_updated_at TIMESTAMP WITHOUT TIME ZONE
    """)
    op.execute("CREATE INDEX IF NOT EXISTS ix_materials_embedding_status ON materials (embedding_status)")
    op.execute("""
        UPDATE materials m
        SET embedding_status = CASE
                WHEN EXISTS (SELECT 1 FROM material_chunks c WHERE c.material_id = m.id) THEN 'done'
                ELSE 'failed'
            END,
            embedding_updated_at = now()
        WHERE m.embedding_updated_at IS NULL
    """)


def downgrade() -> None:
    op.execute("DROP INDEX IF EXISTS ix_materials_embedding_status")
    op.execute("""
        ALTER TABLE materials
            DROP COLUMN IF EXISTS embedding_updated_at,
            DROP COLUMN IF EXISTS embedding_error,
            DROP COLUMN IF EXISTS embedding_attempts,
            DROP COLUMN IF EXISTS embedding_status
    """)
