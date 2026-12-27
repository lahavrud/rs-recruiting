"""convert the seven naive timestamp columns prod still has to timestamptz

Revision ID: 48a1f1562519
Revises: a6d2f0c94e17
Create Date: 2026-12-26 18:00:00.000000

The models and every migration declare these columns ``timestamptz``, but prod
holds them as ``timestamp without time zone``:

- ``application.created_at``, ``application.updated_at``
- ``candidateprofile.created_at``
- ``companyprofile.created_at``
- ``job.created_at``, ``job.updated_at``
- ``user.created_at``

The first two migrations created them naive. #152 (2026-04-23) edited those
migrations in place to ``DateTime(timezone=True)``, after prod had already run
them, so prod kept the old type while every database built since got the new
one. A naive value comes back without a zone and fails against an aware one
(the admin home's 500 of 2026-12-26; #1293's ``as_utc()`` works around it).

The stored values are UTC. Since #152 the models bind these columns as
``timestamptz``, and the only raw writer (``b8d1f04e37a2``'s ``now()``) is a
``timestamptz`` too, so PostgreSQL stores each value converted to the session's
``TimeZone``. Nothing sets it (no ``server_settings``, no ``PGTZ``), and the RDS
parameter group leaves it at the RDS default, UTC. So ``AT TIME ZONE 'UTC'``
keeps every instant.

Only a column that is actually naive is converted, looked up in
``information_schema`` inside the statement, so this is a no-op on every
database built by the chain or by ``create_all`` (dev, CI, tests). Each table
gets one ``ALTER TABLE`` for all its naive columns: one rewrite, not one per
column.

Lock: ``ALTER COLUMN ... TYPE`` rewrites the table and its indexes under ACCESS
EXCLUSIVE until COMMIT. The tables are small, but if a long transaction holds
one, the ALTER would queue and block every read behind it, so ``upgrade()``
sets a 5-second ``lock_timeout``: the migrate gate fails fast instead, and can
be rerun.

Rollback-safe: the previous image already maps these columns as
``DateTime(timezone=True)`` and reads both kinds through ``as_utc()``.

Downgrade warns and does nothing: turning the columns naive again would bring
the drift (and the 500) back, and nothing records which database had them
naive. Every column is timestamptz in the models either way.

Upgrade renders offline (``alembic upgrade --sql``): it uses no bind results.
"""

import logging
from typing import Sequence, Union

from alembic import op

_logger = logging.getLogger("alembic.runtime.migration")

revision: str = "48a1f1562519"
down_revision: Union[str, None] = "a6d2f0c94e17"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

# The columns prod holds naive (read-only check of 2026-12-26); its other 39
# timestamp columns are already timestamptz. Static SQL, so it renders offline:
# one ALTER TABLE per table, built from those of its listed columns that are
# naive right now in the current schema (the search_path's first, as every
# other statement here resolves it). A table with none is skipped.
CONVERT_SQL = """
DO $$
DECLARE
    t record;
    clauses text;
BEGIN
    FOR t IN
        SELECT * FROM (VALUES
            ('application', ARRAY['created_at', 'updated_at']),
            ('candidateprofile', ARRAY['created_at']),
            ('companyprofile', ARRAY['created_at']),
            ('job', ARRAY['created_at', 'updated_at']),
            ('user', ARRAY['created_at'])
        ) AS v (tbl, cols)
    LOOP
        SELECT string_agg(
                   format('ALTER COLUMN %1$I TYPE timestamptz '
                          'USING %1$I AT TIME ZONE ''UTC''', c.column_name),
                   ', ' ORDER BY c.column_name)
          INTO clauses
          FROM information_schema.columns c
         WHERE c.table_schema = current_schema()
           AND c.table_name = t.tbl
           AND c.column_name = ANY (t.cols)
           AND c.data_type = 'timestamp without time zone';
        IF clauses IS NOT NULL THEN
            RAISE NOTICE 'timestamptz: ALTER TABLE % %', t.tbl, clauses;
            EXECUTE format('ALTER TABLE %I.%I ', current_schema(), t.tbl)
                    || clauses;
        END IF;
    END LOOP;
END
$$
"""


def upgrade() -> None:
    """Upgrade schema."""
    # LOCAL: only this migration's transaction (see the docstring).
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.execute(CONVERT_SQL)


def downgrade() -> None:
    """Downgrade schema: warns and keeps timestamptz (see the docstring)."""
    _logger.warning(
        "downgrade is a no-op: the columns %s converted to timestamptz stay "
        "timestamptz, which is what the models declare.",
        revision,
    )
