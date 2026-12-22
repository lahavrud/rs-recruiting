"""add application_note table (per-application admin notes)

Revision ID: c3f7a92e5d18
Revises: e5a1c7d93b04
Create Date: 2026-12-21 12:00:00.000000

Expand-only. ``application.admin_notes`` is NOT touched or dropped here; a later
contract release removes it. The release that ships this keeps writing the
column and mirrors it into one ``is_legacy`` row, so the previous release keeps
working and nothing is lost.

Upgrade is idempotent end to end (``IF NOT EXISTS`` on the table and every
index, ``ON CONFLICT DO NOTHING`` on the backfill) and renders offline: it uses
no bind result, so ``alembic upgrade --sql`` prints it.

The backfill copies every non-blank ``admin_notes`` VERBATIM into an
``is_legacy`` row. No trimming (an earlier migration's ``btrim(x, E'\\v')``
removed the letter "v", as ``\\v`` is not an escape in Postgres). Blank is
detected with ``~ '\\S'``.
  author   = actor of the latest ``application.notes_update`` audit row, if that
             user still exists; else the sole ADMIN user if exactly one exists;
             else NULL
  created  = that audit row's time, else ``application.updated_at``

The unique partial index is created BEFORE the backfill because
``ON CONFLICT (application_id) WHERE is_legacy`` needs it to infer the
arbiter; the table is empty then, so it costs nothing. The remaining indexes
come after the backfill so it is not slowed by index maintenance.

Downgrade never destroys data that exists only in this table: if any note is
native (``NOT is_legacy``) or was edited (``edited_at`` set) it warns and keeps
the table; otherwise every row is a pure copy of the retained column and the
table is dropped. It does not raise.
"""

from typing import Sequence, Union

import sqlalchemy as sa

from alembic import op

revision: str = "c3f7a92e5d18"
down_revision: Union[str, None] = "e5a1c7d93b04"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

# Shared with tests/test_migrations.py so the test runs the very same SQL.
BACKFILL_SQL = r"""
INSERT INTO application_note
    (application_id, author_user_id, body, is_legacy, created_at, edited_at)
SELECT a.id,
       COALESCE(
           u_act.id,
           (SELECT CASE WHEN count(*) = 1 THEN min(u.id) END
              FROM "user" u WHERE u.role = 'ADMIN')
       ),
       a.admin_notes,
       true,
       COALESCE(n.created_at, a.updated_at),
       NULL
FROM application a
LEFT JOIN LATERAL (
    SELECT al.actor_user_id, al.created_at
      FROM audit_log al
     WHERE al.target_type = 'Application'
       AND al.target_id = a.id
       AND al.action = 'application.notes_update'
     ORDER BY al.created_at DESC, al.id DESC
     LIMIT 1
) n ON true
LEFT JOIN "user" u_act ON u_act.id = n.actor_user_id
WHERE a.admin_notes IS NOT NULL AND a.admin_notes ~ '\S'
ON CONFLICT (application_id) WHERE is_legacy DO NOTHING
"""

# Keep the table when it holds anything the retained column does not.
DOWNGRADE_SQL = """
DO $$
BEGIN
    IF to_regclass('application_note') IS NULL THEN
        RETURN;
    END IF;
    IF EXISTS (
        SELECT 1 FROM application_note
         WHERE NOT is_legacy OR edited_at IS NOT NULL
    ) THEN
        RAISE WARNING 'c3f7a92e5d18 downgrade keeps application_note: it holds notes that exist only in this table (native or edited). Nothing was dropped.';
    ELSE
        DROP TABLE application_note;
    END IF;
END
$$
"""


def upgrade() -> None:
    """Upgrade schema."""
    op.create_table(
        "application_note",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("application_id", sa.Integer(), nullable=False),
        sa.Column("author_user_id", sa.Integer(), nullable=True),
        sa.Column("body", sa.Text(), nullable=False),
        sa.Column(
            "is_legacy", sa.Boolean(), server_default=sa.text("false"), nullable=False
        ),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("edited_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(
            ["application_id"], ["application.id"], ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(["author_user_id"], ["user.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
        if_not_exists=True,
    )
    # Needed by the backfill's ON CONFLICT arbiter; the table is still empty.
    op.create_index(
        "uq_application_note_legacy",
        "application_note",
        ["application_id"],
        unique=True,
        postgresql_where=sa.text("is_legacy"),
        if_not_exists=True,
    )
    op.execute(BACKFILL_SQL)
    op.create_index(
        "ix_application_note_application_created",
        "application_note",
        ["application_id", "created_at", "id"],
        if_not_exists=True,
    )
    op.create_index(
        "ix_application_note_author_user_id",
        "application_note",
        ["author_user_id"],
        if_not_exists=True,
    )


def downgrade() -> None:
    """Downgrade schema. Never raises and never drops native or edited notes."""
    op.execute(DOWNGRADE_SQL)
