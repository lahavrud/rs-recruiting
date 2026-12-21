"""add application stages PENDING_CONTACT and IN_ADMIN_REVIEW

Revision ID: e5a1c7d93b04
Revises: a7c4e91b2d58
Create Date: 2026-12-21 00:00:00.000000

Two admin-side stages between PENDING_ADMIN_REVIEW and APPROVED_BY_ADMIN:
``PENDING_CONTACT`` (CV approved, a call is due) and ``IN_ADMIN_REVIEW`` (call
done, admin judging). APPROVED_BY_ADMIN keeps meaning "the company can see it".

Expand-only and pure DDL: two ``ALTER TYPE ... ADD VALUE``, placed BEFORE
APPROVED_BY_ADMIN so the enum's sort order matches ``ApplicationStatus``. No
row is read, rewritten or moved. ``IF NOT EXISTS`` makes a re-run a no-op.
Nothing in this release writes either value yet (the admin UI cannot set them),
so the previous release keeps running unaffected during the rolling deploy.

No bind result is used, so ``alembic upgrade --sql`` renders it offline.
Postgres only; elsewhere the column is plain text and needs no DDL.
"""

import logging
from typing import Sequence, Union

from alembic import op

_logger = logging.getLogger(__name__)

revision: str = "e5a1c7d93b04"
down_revision: Union[str, None] = "a7c4e91b2d58"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_ENUM_NAME = "applicationstatus"
_NEW_VALUES = ("PENDING_CONTACT", "IN_ADMIN_REVIEW")
_BEFORE = "APPROVED_BY_ADMIN"

# Shared with tests/test_migrations.py so the test runs the very same DDL.
ADD_VALUE_STATEMENTS = tuple(
    f"ALTER TYPE {_ENUM_NAME} ADD VALUE IF NOT EXISTS '{v}' BEFORE '{_BEFORE}'"
    for v in _NEW_VALUES
)


def upgrade() -> None:
    """Upgrade schema."""
    if op.get_context().dialect.name != "postgresql":
        return
    for statement in ADD_VALUE_STATEMENTS:
        op.execute(statement)


def downgrade() -> None:
    """Downgrade schema.

    Not reversible: Postgres cannot drop an enum value, and applications may
    already hold the new values. They keep them; nothing is rewritten or lost.

    This deliberately does not raise (CI round-trips the newest migration, and
    an operator rolling back the schema must not be blocked). It warns instead.
    """
    _logger.warning(
        "downgrade is a no-op: Postgres cannot drop enum values, so %s keeps "
        "PENDING_CONTACT and IN_ADMIN_REVIEW and any application holding them "
        "keeps that status. Before rolling back the CODE, run: "
        "UPDATE application SET status='PENDING_ADMIN_REVIEW' WHERE status IN "
        "('PENDING_CONTACT','IN_ADMIN_REVIEW') (the audit log keeps the history).",
        revision,
    )
