"""Model tests for EmailSuppression."""

import pytest
from sqlalchemy.exc import IntegrityError

from rs_shared.enums import EmailSuppressionReason
from rs_shared.models import EmailSuppression


@pytest.mark.asyncio
async def test_one_row_per_address(session):
    """The unique address is the ``ON CONFLICT`` target that makes events idempotent."""
    session.add(
        EmailSuppression(email="a@example.com", reason=EmailSuppressionReason.BOUNCE)
    )
    await session.flush()

    session.add(
        EmailSuppression(email="a@example.com", reason=EmailSuppressionReason.COMPLAINT)
    )
    with pytest.raises(IntegrityError):
        await session.flush()


@pytest.mark.asyncio
async def test_defaults(session):
    row = EmailSuppression(
        email="b@example.com", reason=EmailSuppressionReason.COMPLAINT
    )
    session.add(row)
    await session.flush()

    assert row.id is not None
    assert row.created_at is not None
    assert (row.detail, row.diagnostic, row.feedback_id, row.ses_message_id) == (
        None,
        None,
        None,
        None,
    )
