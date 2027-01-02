"""Tests for the email outbox: durability, idempotency, and the send record.

These run against the real test database rather than a mocked session — the
whole point of the outbox is what survives a commit, which a MagicMock session
cannot demonstrate.
"""

import logging
from datetime import datetime, timedelta, timezone
from unittest.mock import AsyncMock, patch

import pytest
from sqlalchemy import delete, select

from rs_shared.core.services import email_outbox
from rs_shared.core.services.email_suppression import Suppression, suppress
from rs_shared.core.tasks import sweep_email_outbox_task
from rs_shared.enums import EmailStatus, EmailSuppressionReason
from rs_shared.models import CandidateProfile, EmailOutbox, EmailSuppression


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
# Dedup — the same event queued twice
# ---------------------------------------------------------------------------


async def test_dedup_key_collapses_the_same_event_queued_twice(session):
    first = await _queue_row(session, dedup_key="job_closed:42")
    second = await _queue_row(session, dedup_key="job_closed:42")

    assert first is not None
    assert second is None

    rows = (
        (
            await session.execute(
                select(EmailOutbox).where(EmailOutbox.dedup_key == "job_closed:42")
            )
        )
        .scalars()
        .all()
    )
    assert len(rows) == 1


async def test_rows_without_a_dedup_key_never_collide(session):
    first = await _queue_row(session)
    second = await _queue_row(session)

    assert first != second
    assert second is not None


# ---------------------------------------------------------------------------
# Sweeper — the backstop for a failed SQS nudge
# ---------------------------------------------------------------------------


async def test_sweeper_requeues_a_row_whose_nudge_never_landed(session, outbox_db):
    """The silent-loss path: enqueue failed, but the row is committed."""
    outbox_id = await _queue_row(session)
    row = await _get(session, outbox_id)
    row.updated_at = datetime.now(timezone.utc) - timedelta(hours=1)
    await session.commit()

    with patch(
        "rs_shared.core.tasks.enqueue_send_outbox_email_task", new_callable=AsyncMock
    ) as mock_enqueue:
        result = await sweep_email_outbox_task()

    assert result["requeued"] == 1
    mock_enqueue.assert_called_once_with(outbox_id)


async def test_sweeper_leaves_fresh_pending_rows_alone(session, outbox_db):
    await _queue_row(session)

    with patch(
        "rs_shared.core.tasks.enqueue_send_outbox_email_task", new_callable=AsyncMock
    ) as mock_enqueue:
        result = await sweep_email_outbox_task()

    assert result["requeued"] == 0
    mock_enqueue.assert_not_called()


async def test_sweeper_leaves_a_just_retried_row_to_its_redelivery(session, outbox_db):
    """A retried row is old by created_at but fresh by updated_at.

    mark_for_retry returns it to PENDING without touching created_at, so a
    sweeper keyed on creation time would re-nudge it on every pass and race
    the SQS redelivery that is already coming.
    """
    outbox_id = await _queue_row(session)
    row = await _get(session, outbox_id)
    row.created_at = datetime.now(timezone.utc) - timedelta(hours=1)
    await email_outbox.mark_for_retry(session, row, "SMTP timeout")
    await session.commit()

    with patch(
        "rs_shared.core.tasks.enqueue_send_outbox_email_task", new_callable=AsyncMock
    ) as mock_enqueue:
        result = await sweep_email_outbox_task()

    assert result["requeued"] == 0
    mock_enqueue.assert_not_called()


async def test_sweeper_reports_stuck_sending_rows_without_resending(session, outbox_db):
    """A SENDING row may already be in the recipient's inbox — never resend it."""
    outbox_id = await _queue_row(session)
    row = await _get(session, outbox_id)
    row.status = EmailStatus.SENDING
    row.updated_at = datetime.now(timezone.utc) - timedelta(hours=1)
    await session.commit()

    with patch(
        "rs_shared.core.tasks.enqueue_send_outbox_email_task", new_callable=AsyncMock
    ) as mock_enqueue:
        result = await sweep_email_outbox_task()

    assert result["stuck_sending"] == 1
    assert result["requeued"] == 0
    mock_enqueue.assert_not_called()


# ---------------------------------------------------------------------------
# Concurrent claims — routine contention must not page anyone
# ---------------------------------------------------------------------------


async def test_a_send_still_in_flight_is_skipped_without_a_critical(session, caplog):
    """SENDING + recently touched is another worker mid-send, not a crash.

    An at-least-once duplicate lands here routinely. Paging on it would train
    everyone to ignore outbox_row_stuck_sending, which is the one log that
    means an email may really have been lost.
    """
    outbox_id = await _queue_row(session)
    row = await _get(session, outbox_id)
    row.status = EmailStatus.SENDING
    row.updated_at = datetime.now(timezone.utc)
    await session.commit()

    with caplog.at_level(logging.WARNING):
        assert await email_outbox.claim_for_send(session, outbox_id) is None

    events = {r.getMessage() for r in caplog.records}
    assert "outbox_send_skipped_in_flight" in events
    assert "outbox_row_stuck_sending" not in events


async def test_a_send_stalled_past_the_sweep_threshold_is_critical(session, caplog):
    outbox_id = await _queue_row(session)
    row = await _get(session, outbox_id)
    row.status = EmailStatus.SENDING
    row.updated_at = datetime.now(timezone.utc) - timedelta(hours=1)
    await session.commit()

    with caplog.at_level(logging.WARNING):
        assert await email_outbox.claim_for_send(session, outbox_id) is None

    critical = [r.getMessage() for r in caplog.records if r.levelno == logging.CRITICAL]
    assert critical == ["outbox_row_stuck_sending"]


# ---------------------------------------------------------------------------
# Suppression — addresses SES bounced hard or that complained (#1286)
# ---------------------------------------------------------------------------


async def _suppress(session, address: str) -> None:
    await suppress(session, Suppression(address, EmailSuppressionReason.BOUNCE))
    await session.commit()


async def test_insert_records_an_email_to_a_suppressed_address_without_sending(
    session, caplog
):
    caplog.set_level(logging.WARNING)
    await _suppress(session, "gone@test.com")

    assert await _queue_row(session, to="Gone@Test.com") is None  # no nudge

    row = (await session.execute(select(EmailOutbox))).scalar_one()
    assert row.status == EmailStatus.SUPPRESSED
    assert row.to_addrs == ["Gone@Test.com"]
    assert row.last_error and "suppressed" in row.last_error
    [record] = [r for r in caplog.records if r.msg == "email_skipped_suppressed"]
    assert record.to == "Go***@Test.com"


async def test_a_suppressed_email_does_not_hold_its_dedup_key(session):
    """Once the address is unsuppressed, the same action queues it again."""
    await _suppress(session, "gone@test.com")
    assert (
        await _queue_row(session, to="gone@test.com", dedup_key="job_closed:7") is None
    )
    assert (await session.execute(select(EmailOutbox))).scalar_one().dedup_key is None

    await session.execute(delete(EmailSuppression))
    await session.commit()

    assert await _queue_row(session, to="gone@test.com", dedup_key="job_closed:7")


async def test_insert_drops_only_the_suppressed_recipients(session):
    await _suppress(session, "gone@test.com")

    outbox_id = await _queue_row(session, to=["ok@test.com", "gone@test.com"])

    row = await _get(session, outbox_id)
    assert row.status == EmailStatus.PENDING
    assert row.to_addrs == ["ok@test.com"]


async def test_claim_skips_an_address_suppressed_after_queueing(session):
    """A bounce that lands between queueing and sending still stops the send."""
    outbox_id = await _queue_row(session, to="late@test.com")
    await _suppress(session, "late@test.com")

    assert await email_outbox.claim_for_send(session, outbox_id) is None
    await session.commit()

    row = await _get(session, outbox_id)
    assert row.status == EmailStatus.SUPPRESSED
    assert row.attempts == 0
    # Terminal: a redelivered nudge no-ops.
    assert await email_outbox.claim_for_send(session, outbox_id) is None
    assert (await _get(session, outbox_id)).status == EmailStatus.SUPPRESSED


async def test_claim_frees_the_dedup_key_when_it_suppresses(session):
    outbox_id = await _queue_row(session, to="late@test.com", dedup_key="job_closed:8")
    await _suppress(session, "late@test.com")

    assert await email_outbox.claim_for_send(session, outbox_id) is None
    await session.commit()

    assert (await _get(session, outbox_id)).dedup_key is None


async def test_claim_sends_to_the_recipients_left(session):
    outbox_id = await _queue_row(session, to=["ok@test.com", "late@test.com"])
    await _suppress(session, "late@test.com")

    row = await email_outbox.claim_for_send(session, outbox_id)

    assert row is not None
    assert row.status == EmailStatus.SENDING
    assert row.to_addrs == ["ok@test.com"]


# ---------------------------------------------------------------------------
# Email type and per-email headers
# ---------------------------------------------------------------------------


async def test_insert_stores_the_email_type_and_headers(session):
    headers = {"List-Unsubscribe": "<https://example.com/u?token=x>"}
    outbox_id = await _queue_row(
        session, email_type="application_rejection", headers=headers
    )

    row = await _get(session, outbox_id)
    assert row.email_type == "application_rejection"
    assert row.headers == headers


async def test_insert_stores_no_headers_as_null(session):
    """An email with no extra headers stores NULL, not an empty object, like
    every row queued before the column existed."""
    outbox_id = await _queue_row(session, headers={})

    row = await _get(session, outbox_id)
    assert row.headers is None
    assert row.email_type is None


# ---------------------------------------------------------------------------
# Status-email opt-out (#1287): dropped like suppression, for the status types
# ---------------------------------------------------------------------------


async def _opt_out(session, address: str) -> None:
    session.add(
        CandidateProfile(
            full_name="Dana",
            email=address,
            status_emails_off_at=datetime.now(timezone.utc),
        )
    )
    await session.commit()


async def test_insert_records_a_status_email_to_an_opted_out_candidate_unsent(
    session, caplog
):
    caplog.set_level(logging.WARNING)
    await _opt_out(session, "off@test.com")

    outbox_id = await _queue_row(
        session,
        to="off@test.com",
        email_type="application_rejection",
        dedup_key="decline:1",
    )

    assert outbox_id is None  # no nudge
    row = (await session.execute(select(EmailOutbox))).scalar_one()
    assert row.status == EmailStatus.SUPPRESSED
    assert row.last_error == "recipient opted out of status emails"
    assert row.dedup_key is None
    [record] = [r for r in caplog.records if r.msg == "email_skipped_suppressed"]
    assert record.reason == "recipient opted out of status emails"


async def test_an_opt_out_never_stops_an_essential_email(session):
    await _opt_out(session, "off@test.com")

    outbox_id = await _queue_row(
        session, to="off@test.com", email_type="application_received"
    )

    assert (await _get(session, outbox_id)).status == EmailStatus.PENDING


async def test_suppression_wins_the_reason_when_both_apply(session):
    await _opt_out(session, "both@test.com")
    await _suppress(session, "both@test.com")

    await _queue_row(session, to="both@test.com", email_type="job_closed_candidate")

    row = (await session.execute(select(EmailOutbox))).scalar_one()
    assert row.status == EmailStatus.SUPPRESSED
    assert row.last_error and "SES" in row.last_error


async def test_claim_skips_a_candidate_who_opted_out_after_queueing(session):
    """An opt-out between queueing and sending still stops the send."""
    outbox_id = await _queue_row(
        session,
        to="late@test.com",
        email_type="job_closed_candidate",
        dedup_key="job_closed:9",
    )
    await _opt_out(session, "late@test.com")

    assert await email_outbox.claim_for_send(session, outbox_id) is None
    await session.commit()

    row = await _get(session, outbox_id)
    assert row.status == EmailStatus.SUPPRESSED
    assert row.last_error == "recipient opted out of status emails"
    assert row.dedup_key is None
    assert row.attempts == 0


async def test_a_bad_header_fails_in_the_callers_transaction(session):
    """Review of #1341, S2: refused when queued, not after 5 worker retries,
    so the domain change that queued it rolls back too."""
    with pytest.raises(ValueError, match="not an allowed per-email header"):
        await email_outbox.insert_email(
            session,
            to="candidate@test.com",
            subject="s",
            body="b",
            headers={"Resent-To": "other@test.com"},
        )
    await session.rollback()

    assert (await session.execute(select(EmailOutbox))).first() is None


async def test_a_header_value_with_a_line_break_fails_when_queued(session):
    with pytest.raises(ValueError, match="line break"):
        await email_outbox.insert_email(
            session,
            to="candidate@test.com",
            subject="s",
            body="b",
            headers={"List-Unsubscribe": "<https://x>\r\nBcc: a@test.com"},
        )


@pytest.mark.parametrize(
    "char", ["\x00", "\x0b", "\x0c", "\x1c", "\x7f", "\x85", "\xa0", "א"]
)
async def test_a_header_value_outside_printable_ascii_fails_when_queued(session, char):
    """Review of #1341, N5: these passed the queue, then went out wrong or failed."""
    with pytest.raises(ValueError, match="outside printable ASCII"):
        await email_outbox.insert_email(
            session,
            to="candidate@test.com",
            subject="s",
            body="b",
            headers={"List-Unsubscribe": f"<https://x/u?t={char}>"},
        )
    await session.rollback()

    assert (await session.execute(select(EmailOutbox))).first() is None
