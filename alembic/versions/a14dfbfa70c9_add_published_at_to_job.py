"""add published_at to job

Revision ID: a14dfbfa70c9
Revises: c3f7a92e5d18
Create Date: 2026-12-26 12:00:00.000000

Adds a nullable ``published_at`` timestamp to ``job``, recording when the job
last entered PUBLISHED. The admin home's stale-job flag measured a job that
never had an application from ``created_at``, so a job approved long after it
was posted, or reopened, was flagged as stale the moment it went live.

Maintained like ``closed_at``: a trigger (below, copied from models/jobs.py)
stamps it on every entry into PUBLISHED and clears it on the way out, for every
writer, including the old tasks still running during the rolling deploy.

Backfill, for jobs that are PUBLISHED now (every other job stays NULL, as the
trigger would leave it). The best signal available, in order:

1. The newest audit row that put the job into PUBLISHED: ``job_approved``
   (audited since 2026-05-20), an admin ``job.create`` whose detail says
   ``status=PUBLISHED`` (since 2026-11-22), or an admin ``job.update`` whose
   changed fields include ``status`` (since 2026-11-21). The job is PUBLISHED
   now, so the newest audited status change is the one that published it.
2. Else ``updated_at``. Any later edit bumps it, so it can only be late: the
   job looks less stale than it is, never more.
3. Else ``created_at``, which is the old behaviour. ``updated_at`` is NOT NULL,
   so this is only a guard.

Known gap: a job approved after 2026-05-20 and then closed and reopened by an
admin edit before 2026-11-21 has an audited approval but no audited reopen, so
it gets the earlier approval time and may be flagged stale too early. The flag
only suggests closing the job, and the next status change fixes the value.

Expand-only: nullable, no default, and the code that ships with it only reads
it with a fallback to ``created_at``. An ECS rollback to the previous image
leaves an unused column that the trigger keeps current.

Lock: ``ADD COLUMN`` takes ACCESS EXCLUSIVE on ``job`` until COMMIT (which is
what keeps the backfill and the trigger free of a gap). If a long transaction
holds ``job``, the ALTER would queue and block every job read behind it, so
``upgrade()`` sets a 5-second ``lock_timeout``: the migrate gate fails fast
instead, and can be rerun.

Downgrade is lossy: it drops the column, and a later re-upgrade re-estimates
every value from the audit log (a reopen that was not audited goes back to its
approval time). Run it only after rolling the image back: the new mapper
selects ``published_at`` on every ``Job`` load, so dropping the column under
the new image breaks every job read.

Upgrade renders offline (``alembic upgrade --sql``): it uses no bind results.
"""

from typing import Sequence, Union

import sqlalchemy as sa

from alembic import op

revision: str = "a14dfbfa70c9"
down_revision: Union[str, Sequence[str], None] = "c3f7a92e5d18"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

# Copied verbatim from PUBLISHED_AT_FUNCTION_SQL / PUBLISHED_AT_TRIGGER_SQL in
# libs/shared/rs_shared/models/jobs.py, which is how dev and test get the same
# trigger (they build the schema with create_all, not by running migrations).
# Copied rather than imported because a migration must stay frozen.
# tests/test_migrations.py fails if the two ever diverge.
PUBLISHED_AT_FUNCTION_SQL = """
CREATE OR REPLACE FUNCTION job_stamp_published_at() RETURNS trigger AS $$
BEGIN
    IF NEW.status = 'PUBLISHED'
       AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'PUBLISHED') THEN
        IF NEW.published_at IS NULL THEN
            NEW.published_at := now();
        END IF;
    ELSIF NEW.status <> 'PUBLISHED' THEN
        NEW.published_at := NULL;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;
"""

PUBLISHED_AT_TRIGGER_SQL = """
CREATE TRIGGER job_published_at_stamp
BEFORE INSERT OR UPDATE OF status ON job
FOR EACH ROW EXECUTE FUNCTION job_stamp_published_at()
"""

# The audit details matched here are the ones the services write:
# ``source=admin,status=PUBLISHED`` (admin create) and ``fields=a,b,status``
# (an update's changed field names, sorted, comma-joined). The regexes anchor
# on the separators so a field merely containing "status" does not match.
# Guarded on NULL, so a re-run changes nothing. It sets only published_at, so
# neither job trigger fires (both are ``UPDATE OF status``) and, being plain
# SQL, it leaves updated_at alone. One row per published job: sub-second at
# this app's scale (check with ``SELECT count(*) FROM job WHERE status =
# 'PUBLISHED'`` before applying).
BACKFILL_SQL = """
UPDATE job
SET published_at = COALESCE(
    (
        SELECT max(a.created_at)
        FROM audit_log a
        WHERE a.target_type = 'job'
          AND a.target_id = job.id
          AND (
                a.action = 'job_approved'
             OR (a.action = 'job.create'
                 AND a.detail ~ '(^|,)status=PUBLISHED(,|$)')
             OR (a.action = 'job.update'
                 AND a.detail ~ '^fields=(.*,)?status(,|$)')
          )
    ),
    job.updated_at,
    job.created_at
)
WHERE job.status = 'PUBLISHED'
  AND job.published_at IS NULL
"""


def upgrade() -> None:
    """Upgrade schema."""
    # LOCAL: only this migration's transaction (see the docstring).
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.add_column(
        "job",
        sa.Column("published_at", sa.DateTime(timezone=True), nullable=True),
    )
    # Before the trigger, like the closed_at migration: the backfill does not
    # touch status, so the order does not change its result, but a reader
    # should not have to check that.
    op.execute(BACKFILL_SQL)

    op.execute(PUBLISHED_AT_FUNCTION_SQL)
    # The table already exists here, unlike the create_all path, so an earlier
    # trigger of the same name could be present.
    op.execute("DROP TRIGGER IF EXISTS job_published_at_stamp ON job")
    op.execute(PUBLISHED_AT_TRIGGER_SQL)


def downgrade() -> None:
    """Downgrade schema."""
    op.execute("DROP TRIGGER IF EXISTS job_published_at_stamp ON job")
    op.execute("DROP FUNCTION IF EXISTS job_stamp_published_at()")
    op.drop_column("job", "published_at")
