"""Tests for ``send_outbox_email_task``: the worker's email delivery path.

They run against the real test database: what the task guarantees is what
survives each of its three commits, which a mocked session cannot show.
The outbox service itself (insert, dedup, claim) and the sweeper are tested in
``tests/core/services/test_email_outbox.py``.
"""

from unittest.mock import AsyncMock, patch

import pytest
from sqlalchemy import select

from rs_shared.core.email_tasks import send_outbox_email_task
from rs_shared.core.services import email_outbox
from rs_shared.core.services.email import SendResult
from rs_shared.core.services.email_suppression import Suppression, suppress
from rs_shared.enums import EmailStatus, EmailSuppressionReason
from rs_shared.models import EmailOutbox


async def _queue_row(session, **overrides) -> int:
    """Insert a PENDING row and commit it, as a service call site would."""
    kwargs = {
        "to": "candidate@test.com",
        "subject": "נושא",
        "body": "גוף ההודעה",
        **overrides,
    }
    outbox_id = await email_outbox.insert_email(session, **kwargs)
    await session.commit()
    return outbox_id


async def _get(session, outbox_id: int) -> EmailOutbox:
    row = (
        await session.execute(select(EmailOutbox).where(EmailOutbox.id == outbox_id))
    ).scalar_one()
    await session.refresh(row)
    return row


# ---------------------------------------------------------------------------
# Happy path — the send record
# ---------------------------------------------------------------------------


async def test_send_marks_row_sent_and_records_when(session, outbox_db, fake_provider):
    outbox_id = await _queue_row(session)

    sent = await send_outbox_email_task(outbox_id)

    assert sent is True
    fake_provider.send_email.assert_called_once()
    row = await _get(session, outbox_id)
    assert row.status == EmailStatus.SENT
    assert row.sent_at is not None
    assert row.attempts == 1


async def test_send_passes_the_rows_headers_to_the_provider(
    session, outbox_db, fake_provider
):
    """Headers rendered at queue time go out with the email, whichever
    provider sends it."""
    headers = {"List-Unsubscribe": "<https://example.com/u?token=x>"}
    outbox_id = await _queue_row(session, headers=headers, email_type="x")

    await send_outbox_email_task(outbox_id)

    assert fake_provider.send_email.call_args.kwargs["headers"] == headers


async def test_send_of_a_row_without_headers_passes_none(
    session, outbox_db, fake_provider
):
    """A row queued before the column existed (NULL) sends as before."""
    outbox_id = await _queue_row(session)

    await send_outbox_email_task(outbox_id)

    assert fake_provider.send_email.call_args.kwargs["headers"] is None


async def test_send_stores_the_provider_message_id(session, outbox_db, fake_provider):
    """The provider's id for the message is kept, so a delivery can be traced
    in the provider's logs later."""
    outbox_id = await _queue_row(session)

    await send_outbox_email_task(outbox_id)

    row = await _get(session, outbox_id)
    assert row.provider_message_id == "ses-test-id"


async def test_send_without_a_provider_id_still_marks_sent(
    session, outbox_db, fake_provider
):
    """SMTP gives no message id (prod sends through Resend over SMTP): the row
    is SENT with the id left empty."""
    fake_provider.send_email.return_value = SendResult(sent=True)
    outbox_id = await _queue_row(session)

    assert await send_outbox_email_task(outbox_id) is True

    row = await _get(session, outbox_id)
    assert row.status == EmailStatus.SENT
    assert row.provider_message_id is None


async def test_send_normalizes_single_recipient_to_a_list(
    session, outbox_db, fake_provider
):
    outbox_id = await _queue_row(session, to="one@test.com")

    await send_outbox_email_task(outbox_id)

    assert fake_provider.send_email.call_args.kwargs["to"] == ["one@test.com"]


# ---------------------------------------------------------------------------
# Idempotency — SQS is at-least-once
# ---------------------------------------------------------------------------


async def test_redelivery_of_a_sent_row_does_not_send_again(
    session, outbox_db, fake_provider
):
    outbox_id = await _queue_row(session)

    first = await send_outbox_email_task(outbox_id)
    second = await send_outbox_email_task(outbox_id)  # SQS redelivers

    assert first is True
    assert second is False
    assert fake_provider.send_email.call_count == 1


async def test_quota_failure_does_not_cause_a_duplicate_send(
    session, outbox_db, fake_provider
):
    """The regression this outbox was built for.

    The quota bump used to run in its own transaction *after* a successful
    send. When it failed, the exception propagated, SQS redelivered, and the
    recipient got the email twice. The bump now shares the mark-sent
    transaction, so a failure leaves the row in SENDING — which the claim
    guard refuses to resend.
    """
    outbox_id = await _queue_row(session)

    with patch(
        "rs_shared.core.services.email_outbox.increment_and_alert",
        new_callable=AsyncMock,
        side_effect=RuntimeError("quota table unavailable"),
    ):
        with pytest.raises(RuntimeError, match="quota table unavailable"):
            await send_outbox_email_task(outbox_id)

    assert fake_provider.send_email.call_count == 1
    row = await _get(session, outbox_id)
    assert row.status == EmailStatus.SENDING

    # The redelivery that used to double-send.
    resent = await send_outbox_email_task(outbox_id)

    assert resent is False
    assert fake_provider.send_email.call_count == 1


# ---------------------------------------------------------------------------
# Failure handling
# ---------------------------------------------------------------------------


async def test_transient_failure_returns_row_to_pending_and_raises(session, outbox_db):
    outbox_id = await _queue_row(session)
    provider = AsyncMock()
    provider.send_email.side_effect = RuntimeError("SES throttled")

    with patch("rs_shared.core.email_tasks.get_email_provider", return_value=provider):
        with pytest.raises(RuntimeError, match="SES throttled"):
            await send_outbox_email_task(outbox_id)

    row = await _get(session, outbox_id)
    assert row.status == EmailStatus.PENDING  # claimable again on redelivery
    assert row.attempts == 1
    assert "SES throttled" in row.last_error


async def test_provider_reporting_a_failed_send_is_treated_as_a_failure(
    session, outbox_db
):
    outbox_id = await _queue_row(session)
    provider = AsyncMock()
    provider.send_email.return_value = SendResult(sent=False)

    with patch("rs_shared.core.email_tasks.get_email_provider", return_value=provider):
        with pytest.raises(RuntimeError, match="reported a failed send"):
            await send_outbox_email_task(outbox_id)

    row = await _get(session, outbox_id)
    assert row.status == EmailStatus.PENDING


async def test_row_is_parked_as_failed_once_attempts_are_exhausted(session, outbox_db):
    outbox_id = await _queue_row(session)
    row = await _get(session, outbox_id)
    row.attempts = email_outbox.MAX_SEND_ATTEMPTS
    await session.commit()

    provider = AsyncMock()
    provider.send_email.side_effect = RuntimeError("still failing")

    with patch("rs_shared.core.email_tasks.get_email_provider", return_value=provider):
        # No raise — the message is done being retried.
        result = await send_outbox_email_task(outbox_id)

    assert result is False
    row = await _get(session, outbox_id)
    assert row.status == EmailStatus.FAILED
    assert "still failing" in row.last_error


async def test_a_failed_row_is_never_picked_up_again(session, outbox_db, fake_provider):
    outbox_id = await _queue_row(session)
    row = await _get(session, outbox_id)
    row.status = EmailStatus.FAILED
    await session.commit()

    result = await send_outbox_email_task(outbox_id)

    assert result is False
    fake_provider.send_email.assert_not_called()


async def test_missing_row_is_a_no_op(session, outbox_db, fake_provider):
    result = await send_outbox_email_task(999999)

    assert result is False
    fake_provider.send_email.assert_not_called()


async def test_send_never_calls_the_provider_for_a_suppressed_address(
    session, outbox_db, fake_provider
):
    """The address bounced hard after the email was queued (#1286)."""
    outbox_id = await _queue_row(session)
    row = await _get(session, outbox_id)
    await suppress(session, Suppression(row.to_addrs[0], EmailSuppressionReason.BOUNCE))
    await session.commit()

    assert await send_outbox_email_task(outbox_id) is False

    fake_provider.send_email.assert_not_called()
    assert (await _get(session, outbox_id)).status == EmailStatus.SUPPRESSED
