"""add email_suppression table (addresses SES bounced hard or complained about)

Revision ID: a6d2f0c94e17
Revises: c3f7a92e5d18
Create Date: 2026-12-26 12:00:00.000000

Expand-only: a new table, no backfill, nothing existing is touched. The release
before this one never reads it, so rolling the app back leaves it unused.
``email_outbox.status`` is Text, so the new ``SUPPRESSED`` status needs no
schema change.

Upgrade is idempotent (``IF NOT EXISTS``) and renders offline, so
``alembic upgrade --sql`` prints it.

Downgrade never destroys the list: the rows exist only here, and dropping them
would let the app email addresses SES told us to stop emailing. If the table
holds any row it warns and keeps it; only an empty table is dropped. It does
not raise.
"""

from typing import Sequence, Union

import sqlalchemy as sa

from alembic import op

revision: str = "a6d2f0c94e17"
down_revision: Union[str, None] = "c3f7a92e5d18"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

DOWNGRADE_SQL = """
DO $$
BEGIN
    IF to_regclass('email_suppression') IS NULL THEN
        RETURN;
    END IF;
    IF EXISTS (SELECT 1 FROM email_suppression) THEN
        RAISE WARNING 'a6d2f0c94e17 downgrade keeps email_suppression: it holds suppressed addresses that exist only in this table. Nothing was dropped.';
    ELSE
        DROP TABLE email_suppression;
    END IF;
END
$$
"""


def upgrade() -> None:
    """Upgrade schema."""
    op.create_table(
        "email_suppression",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("email", sa.Text(), nullable=False),
        sa.Column("reason", sa.Text(), nullable=False),
        sa.Column("detail", sa.Text(), nullable=True),
        sa.Column("diagnostic", sa.Text(), nullable=True),
        sa.Column("feedback_id", sa.Text(), nullable=True),
        sa.Column("ses_message_id", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id"),
        # Postgres's default name, the one create_all gives the model's unique=True.
        sa.UniqueConstraint("email", name="email_suppression_email_key"),
        if_not_exists=True,
    )


def downgrade() -> None:
    """Drop the table only when it is empty; otherwise warn and keep it."""
    op.execute(DOWNGRADE_SQL)
