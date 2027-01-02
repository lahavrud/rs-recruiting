"""add candidateprofile.status_emails_off_at (status-email opt-out)

Revision ID: 497e75c7bc0d
Revises: 3cc63e3b8e45
Create Date: 2026-12-28 19:00:00.000000

A candidate can stop the status-update emails (decline, job closed) by the
unsubscribe link in them or the profile toggle (#1287). NULL, the value of
every existing row, means they are still sent, which is today's behaviour.

Expand-only: one nullable column, no default, no backfill. The previous
release never reads it and its inserts leave it NULL, so an ECS rollback
works with the column in place (it would ignore an opt-out made meanwhile
until the next deploy; the column keeps it).

``lock_timeout``: ALTER TABLE takes an ACCESS EXCLUSIVE lock on a table every
apply and admin page reads; a timeout just fails the migrate gate, which can
be rerun.

Downgrade drops the column, and with it every recorded opt-out.
"""

from typing import Sequence, Union

import sqlalchemy as sa

from alembic import op

revision: str = "497e75c7bc0d"
down_revision: Union[str, Sequence[str], None] = "3cc63e3b8e45"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.add_column(
        "candidateprofile",
        sa.Column("status_emails_off_at", sa.DateTime(timezone=True), nullable=True),
        if_not_exists=True,
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.drop_column("candidateprofile", "status_emails_off_at", if_exists=True)
