"""add decline_emailed_at to application

Revision ID: 5127c2188b13
Revises: a6d2f0c94e17
Create Date: 2026-12-26 18:00:00.000000

Adds a nullable ``decline_emailed_at`` timestamp to ``application``: when RS's
decline email (the REJECTED_BY_ADMIN screen-out) was last queued for it. The
job page's decline step reads it to tell the admin that a reopened candidate
already has a decline for this job, and then defaults to sending nothing. A
reopen keeps the value.

Backfill, for applications that already had a decline email. The best signal
available, in order:

1. The newest ``application.status_change`` audit row (audited since
   2026-05-09) whose detail ends in ``->REJECTED_BY_ADMIN``, or in
   ``->REJECTED`` from before the status split of 2026-07-11, when every
   rejection was RS's (company actions are audited only since 2026-11-21). A
   move that skipped the email is audited as ``...->REJECTED_BY_ADMIN (no
   email)``, so the anchored pattern leaves it out.
2. Else, for an application that is REJECTED_BY_ADMIN now, its
   ``updated_at``. That covers declines from before the audit log; until
   ``notify_candidate`` (2026-12-26), every admin move into a rejection
   queued the email.

Both lean towards "already emailed". That is the safe side: it only changes
the decline step's default to "no email", with a line saying why, and the
admin can still send. The other side would email a candidate twice.

Expand-only: nullable, no default. The code that ships with it treats NULL as
"no decline email yet". An ECS rollback to the previous image leaves a column
that nothing writes.

Lock: ``ADD COLUMN`` with no default is a catalog change, but it takes ACCESS
EXCLUSIVE on ``application`` until COMMIT. If a long transaction holds the
table, the ALTER would queue and block every application read behind it, so
``upgrade()`` sets a 5-second ``lock_timeout``: the migrate gate fails fast
instead, and can be rerun.

Downgrade drops the column. It is lossy only for declines made after the
upgrade, and those are in the audit log, so a re-upgrade restores them.

Upgrade renders offline (``alembic upgrade --sql``): it uses no bind results.
"""

from typing import Sequence, Union

import sqlalchemy as sa

from alembic import op

revision: str = "5127c2188b13"
down_revision: Union[str, Sequence[str], None] = "a6d2f0c94e17"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

# The details matched are the ones services/admin/_application_status.py
# writes: ``<OLD>-><NEW>``, plus `` (no email)`` when the email was skipped.
# Guarded on NULL, so a re-run changes nothing. Plain SQL that sets only this
# column, so ``updated_at`` stays as it was. One row per application ever
# declined: sub-second at this app's scale.
BACKFILL_SQL = """
UPDATE application
SET decline_emailed_at = COALESCE(
    (
        SELECT max(a.created_at)
        FROM audit_log a
        WHERE a.action = 'application.status_change'
          AND a.target_type = 'Application'
          AND a.target_id = application.id
          AND a.detail ~ '->REJECTED(_BY_ADMIN)?$'
    ),
    CASE
        WHEN application.status = 'REJECTED_BY_ADMIN'
        THEN application.updated_at
    END
)
WHERE application.decline_emailed_at IS NULL
"""


def upgrade() -> None:
    """Upgrade schema."""
    # LOCAL: only this migration's transaction (see the docstring).
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.add_column(
        "application",
        sa.Column("decline_emailed_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.execute(BACKFILL_SQL)


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_column("application", "decline_emailed_at")
