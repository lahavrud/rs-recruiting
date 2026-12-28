"""add retained_document table (signed contracts kept after a company is deleted)

Revision ID: 07b18628a384
Revises: 5127c2188b13
Create Date: 2026-12-28 12:00:00.000000

Deleting a company used to delete its signed contract PDF and signature image
at once. The bookkeeping instructions (s. 25) require keeping business
documents for 7 years from the end of the tax year, so the deletion now leaves
those files in storage and records one row per file here; the nightly cleanup
deletes file and row after ``retain_until`` (31 December, Israel time, of the
deletion's year plus 7).

Expand-only: a new table, no backfill, nothing existing is touched or locked.
The release before this one never reads it, so rolling the app back leaves it
unused. No ``lock_timeout``: creating a table locks nothing another
transaction holds.

Upgrade is idempotent (``IF NOT EXISTS``) and renders offline, so
``alembic upgrade --sql`` prints it.

Downgrade never destroys a retained contract: a row is the only record of
which retained file belongs to which deleted company, and the files would then
never be purged. If the table holds any row it warns and keeps it; only an
empty table is dropped. It does not raise.
"""

from typing import Sequence, Union

import sqlalchemy as sa

from alembic import op

revision: str = "07b18628a384"
down_revision: Union[str, Sequence[str], None] = "5127c2188b13"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

DOWNGRADE_SQL = """
DO $$
BEGIN
    IF to_regclass('retained_document') IS NULL THEN
        RETURN;
    END IF;
    IF EXISTS (SELECT 1 FROM retained_document) THEN
        RAISE WARNING '07b18628a384 downgrade keeps retained_document: it records retained contracts of deleted companies that exist nowhere else. Nothing was dropped.';
    ELSE
        DROP TABLE retained_document;
    END IF;
END
$$
"""


def upgrade() -> None:
    """Upgrade schema."""
    op.create_table(
        "retained_document",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("kind", sa.Text(), nullable=False),
        sa.Column("storage_key", sa.Text(), nullable=False),
        sa.Column("deleted_company_id", sa.Integer(), nullable=False),
        sa.Column("company_name", sa.Text(), nullable=False),
        sa.Column("company_registration_number", sa.String(length=9), nullable=True),
        sa.Column("contact_name", sa.String(length=201), nullable=True),
        sa.Column("signed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("signer_ip", sa.String(length=45), nullable=True),
        sa.Column("terms_version", sa.String(length=20), nullable=True),
        sa.Column("retain_until", sa.DateTime(timezone=True), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id"),
        # Postgres's default name, the one create_all gives the model's unique=True.
        sa.UniqueConstraint("storage_key", name="retained_document_storage_key_key"),
        if_not_exists=True,
    )
    op.create_index(
        "ix_retained_document_deleted_company_id",
        "retained_document",
        ["deleted_company_id"],
        if_not_exists=True,
    )
    op.create_index(
        "ix_retained_document_retain_until",
        "retained_document",
        ["retain_until"],
        if_not_exists=True,
    )


def downgrade() -> None:
    """Drop the table only when it is empty; otherwise warn and keep it."""
    op.execute(DOWNGRADE_SQL)
