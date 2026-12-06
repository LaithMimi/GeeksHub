"""Cascade deletes from materials to the rows that hang off them.

Deleting a material (admin delete, undo-approve) failed with a foreign-key
violation as soon as anyone had viewed, noted or embedded it, because none of
the four FKs to materials.id had an ON DELETE rule. Those rows mean nothing
without the file, so they now go with it.

Existing constraints are found by what they reference, not by name, so a
differently named FK on prod can't survive next to the new one and keep
blocking deletes. The new one gets Postgres' default name
(<table>_<column>_fkey), matching what create_all produces on a fresh DB.
Drop and re-add run in one transaction, so the constraint is never missing.

Revision ID: 0005_material_fk_cascade
Revises: 0004_user_subscription
Create Date: 2026-12-06
"""
from alembic import op

revision = "0005_material_fk_cascade"
down_revision = "0004_user_subscription"
branch_labels = None
depends_on = None

# (table, column) pairs referencing materials.id
_FKS = [
    ("material_chunks", "material_id"),
    ("user_notes", "file_id"),
    ("user_recent_files", "file_id"),
    ("file_viewing_sessions", "file_id"),
]


def _recreate(on_delete: str) -> None:
    for table, column in _FKS:
        # Drop every FK on <table>(<column>) that points at materials, whatever its name.
        op.execute(f"""
            DO $$
            DECLARE c record;
            BEGIN
                FOR c IN
                    SELECT con.conname
                    FROM pg_constraint con
                    JOIN pg_attribute att
                      ON att.attrelid = con.conrelid AND att.attnum = ANY (con.conkey)
                    WHERE con.contype = 'f'
                      AND con.conrelid = '{table}'::regclass
                      AND con.confrelid = 'materials'::regclass
                      AND att.attname = '{column}'
                LOOP
                    EXECUTE format('ALTER TABLE {table} DROP CONSTRAINT %I', c.conname);
                END LOOP;
            END $$
        """)
        op.execute(f"""
            ALTER TABLE {table}
                ADD CONSTRAINT {table}_{column}_fkey FOREIGN KEY ({column})
                    REFERENCES materials (id) {on_delete}
        """)


def upgrade() -> None:
    _recreate("ON DELETE CASCADE")


def downgrade() -> None:
    _recreate("")
