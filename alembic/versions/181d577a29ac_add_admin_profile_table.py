"""add admin_profile table (an admin's name and phone)

Revision ID: 181d577a29ac
Revises: 48a1f1562519
Create Date: 2026-12-26 12:00:00.000000

Expand-only: one new table, nothing existing changes. No backfill: a missing
row reads as empty fields, and the first save writes it.

The FK takes a SHARE ROW EXCLUSIVE lock on "user" for the CREATE. Row locks
(a refresh's FOR SHARE, the session lock's FOR NO KEY UPDATE) do not conflict
with it; a write to "user" (registration, activation, a password change) does.
A lock request that waits queues every later one behind it, so the CREATE
waiting on one such write would hold up the writes after it. ``lock_timeout``
makes that fail the migration in 5 s instead; rerun it.

Renders offline (``alembic upgrade --sql``): no bind result is used.

Downgrade keeps the table if it holds any row: the names and phones exist only
here. It warns and does nothing rather than raise, so an operator rolling the
schema back is not blocked. An empty table is dropped.
"""

from typing import Sequence, Union

import sqlalchemy as sa

from alembic import op

revision: str = "181d577a29ac"
down_revision: Union[str, None] = "48a1f1562519"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

# Keep the table when it holds data that exists nowhere else.
DOWNGRADE_SQL = """
DO $$
BEGIN
    IF to_regclass('admin_profile') IS NULL THEN
        RETURN;
    END IF;
    IF EXISTS (SELECT 1 FROM admin_profile) THEN
        RAISE WARNING '181d577a29ac downgrade keeps admin_profile: it holds admin names and phones that exist only in this table. Nothing was dropped.';
    ELSE
        DROP TABLE admin_profile;
    END IF;
END
$$
"""


def upgrade() -> None:
    """Upgrade schema."""
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.create_table(
        "admin_profile",
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("full_name", sa.String(length=100), nullable=True),
        sa.Column("phone", sa.String(length=30), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["user.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("user_id"),
        if_not_exists=True,
    )


def downgrade() -> None:
    """Downgrade schema. Never raises and never drops saved profiles."""
    op.execute(DOWNGRADE_SQL)
