"""add email_type and headers to email_outbox

Revision ID: 3cc63e3b8e45
Revises: 07b18628a384
Create Date: 2026-12-28 18:00:00.000000

Each outbox row now records which EMAIL_TYPES entry it was rendered from
(``email_type``) and any extra message headers the send must put on it
(``headers``, e.g. ``List-Unsubscribe`` on the candidate status emails).

Expand-only: two nullable columns, no default, no backfill. Adding them is a
catalog change; the release before this one never reads them, and its inserts
leave them NULL, so rolling the app back works with the columns in place. A
row queued by the old release is sent with no extra headers, as before.

``lock_timeout``: ALTER TABLE takes an ACCESS EXCLUSIVE lock, and the worker
updates outbox rows on every send; waiting behind one would block every
queued email, while a timeout just fails the migrate gate, which can be rerun.

Downgrade drops both columns (their content is a copy of what each email was
rendered with, and is redacted after 30 days anyway). Roll the app back to the
previous release first: this release inserts and selects both columns, so
running the downgrade under it fails every ``queue_email``, and with it the
transaction of the registration, application or decline that queued it.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "3cc63e3b8e45"
down_revision: Union[str, Sequence[str], None] = "07b18628a384"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.add_column(
        "email_outbox",
        sa.Column("email_type", sa.Text(), nullable=True),
        if_not_exists=True,
    )
    op.add_column(
        "email_outbox",
        sa.Column("headers", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        if_not_exists=True,
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.drop_column("email_outbox", "headers", if_exists=True)
    op.drop_column("email_outbox", "email_type", if_exists=True)
