"""Outbox row lifecycle — the DB half of transactional email delivery.

Framework-free and SQS-free on purpose: this module only moves ``EmailOutbox``
rows between states. The producer/consumer wiring (inserting inside the
caller's transaction, nudging SQS, calling the provider) lives in
``core/tasks.py``, which imports from here. Keeping the dependency one-way
avoids a cycle and keeps the state machine testable without a queue.

State machine (see ``enums.EmailStatus``)::

    PENDING ──claim_for_send──► SENDING ──mark_sent───────► SENT
       │                                ├─mark_for_retry──► PENDING
       │                                └─mark_failed─────► FAILED
       └─insert_email / claim_for_send─► SUPPRESSED  (no sendable recipient)

Suppressed addresses (``email_suppression``, fed by SES bounce and complaint
events) are dropped from a row twice: when it is inserted, and again when it is
claimed, so an address that bounced after the email was queued is still skipped.
Status emails to a candidate who opted out (``email_optout``) are dropped alike.

``claim_for_send`` is the idempotency guard. SQS is at-least-once, so the same
``outbox_id`` can arrive more than once; only a row in PENDING is claimable,
which makes a redelivered send a no-op instead of a second email.
"""

import logging
from datetime import datetime, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from rs_shared.core.infrastructure.config import settings
from rs_shared.core.services.email_mime import validate_headers
from rs_shared.core.services.email_optout import split_opted_out
from rs_shared.core.services.email_quota import increment_and_alert
from rs_shared.core.services.email_suppression import split_suppressed
from rs_shared.core.task_contract import Attachment, encode_attachments
from rs_shared.core.utils import mask_email
from rs_shared.enums import EmailStatus
from rs_shared.models import EmailOutbox

logger = logging.getLogger(__name__)

# After this many attempts a row is parked in FAILED rather than redelivered
# forever. SQS's maxReceiveCount would eventually DLQ it anyway; parking it
# here keeps the reason queryable next to the payload.
MAX_SEND_ATTEMPTS = 5

# ``last_error`` of a row never sent: its recipients are suppressed, or opted out.
_SUPPRESSED_ERROR = "recipient suppressed (SES bounce or complaint)"
_OPTED_OUT_ERROR = "recipient opted out of status emails"


def _now() -> datetime:
    return datetime.now(timezone.utc)


def sweep_cutoff() -> datetime:
    """Rows untouched since this instant are the sweeper's business.

    One definition of "stale" for every caller: the sweeper's two queries and
    ``claim_for_send``'s stuck-vs-in-flight call all derive from this, so they
    cannot drift into disagreeing about which rows need a human.
    """
    return _now() - timedelta(minutes=settings.email_outbox_sweep_after_minutes)


def _is_stale(updated_at: datetime) -> bool:
    return updated_at < sweep_cutoff()


async def insert_email(
    session: AsyncSession,
    to: str | list[str],
    subject: str,
    body: str,
    html_body: str | None = None,
    attachments: list[Attachment] | None = None,
    from_email: str | None = None,
    dedup_key: str | None = None,
    email_type: str | None = None,
    headers: dict[str, str] | None = None,
) -> int | None:
    """Insert a PENDING outbox row in the caller's transaction.

    Returns the new row id, or ``None`` when there is nothing to send: either
    ``dedup_key`` collided with an existing row (the email is already queued or
    sent), or every recipient is suppressed. A suppressed email still gets a
    row, in SUPPRESSED, so the skipped send is on record next to its payload;
    suppressed addresses are dropped from a row that has other recipients.
    A SUPPRESSED row holds no ``dedup_key``: once the address is unsuppressed,
    repeating the action must queue the email afresh (some keys, such as
    ``job_closed:<application>``, are used once ever).

    Uses ``ON CONFLICT DO NOTHING`` rather than catching IntegrityError: a
    constraint violation would poison the caller's transaction and roll back
    the domain change that triggered the email. A NULL ``dedup_key`` never
    conflicts (Postgres treats NULLs as distinct), so opting out is the
    default.
    """
    # Before any write, so a bad header fails the caller's transaction, not a
    # committed row after the worker's retries.
    validate_headers(headers)
    now = _now()
    to_addrs, suppressed = await split_suppressed(
        session, [to] if isinstance(to, str) else list(to)
    )
    to_addrs, opted_out = await split_opted_out(session, email_type, to_addrs)
    status = EmailStatus.PENDING if to_addrs else EmailStatus.SUPPRESSED
    error = _OPTED_OUT_ERROR if opted_out and not suppressed else _SUPPRESSED_ERROR
    stmt = (
        pg_insert(EmailOutbox.__table__)
        .values(
            dedup_key=dedup_key if status == EmailStatus.PENDING else None,
            to_addrs=to_addrs or suppressed + opted_out,
            subject=subject,
            body=body,
            html_body=html_body,
            attachments=encode_attachments(attachments),
            from_email=from_email,
            email_type=email_type,
            headers=headers or None,
            status=status.value,
            last_error=error if status == EmailStatus.SUPPRESSED else None,
            attempts=0,
            created_at=now,
            updated_at=now,
        )
        .on_conflict_do_nothing(index_elements=["dedup_key"])
        .returning(EmailOutbox.__table__.c.id)
    )
    outbox_id = (await session.execute(stmt)).scalar_one_or_none()
    if outbox_id is None:
        logger.info("email_deduped", extra={"dedup_key": dedup_key})
        return None
    if status == EmailStatus.SUPPRESSED:
        logger.warning(
            "email_skipped_suppressed",
            extra={
                "outbox_id": outbox_id,
                "to": mask_email(suppressed + opted_out),
                "reason": error,
            },
        )
        return None
    return outbox_id


async def claim_for_send(session: AsyncSession, outbox_id: int) -> EmailOutbox | None:
    """Lock a row and transition PENDING → SENDING.

    Returns the row when the caller now owns the send, or ``None`` when it
    must not send. ``None`` covers every not-our-turn case:

    * SENT / FAILED / SUPPRESSED — terminal; a redelivered message lands
      here and no-ops.
    * every recipient was suppressed since the row was queued — the row
      moves to SUPPRESSED instead of SENDING and gives up its ``dedup_key``
      (see ``insert_email``). Some suppressed: they are dropped from
      ``to_addrs`` and the rest are sent.
    * SENDING — a previous attempt reached this point and did not finish. It
      may or may not have hit the provider, so resending risks a duplicate.
      We refuse and let ``sweep_email_outbox_task`` surface it for a human.
      That trades a possible lost email for never double-emailing a candidate.

    A SENDING row is only *stuck* once it has sat there past the sweep
    threshold. Before that it is almost certainly a send still in flight, and
    hitting this branch is routine: an at-least-once duplicate, or the
    sweeper's nudge racing an SQS redelivery. Those log at WARNING under a
    distinct event name, so ``outbox_row_stuck_sending`` stays a CRITICAL that
    only fires when a worker really did die mid-send — an alert that fires on
    normal contention is one nobody reads.
    """
    row = (
        await session.execute(
            select(EmailOutbox).where(EmailOutbox.id == outbox_id).with_for_update()
        )
    ).scalar_one_or_none()

    if row is None:
        logger.warning("outbox_row_missing", extra={"outbox_id": outbox_id})
        return None
    if row.status in (EmailStatus.SENT, EmailStatus.FAILED, EmailStatus.SUPPRESSED):
        logger.info(
            "outbox_send_skipped_terminal",
            extra={"outbox_id": outbox_id, "status": row.status},
        )
        return None
    if row.status == EmailStatus.SENDING:
        if _is_stale(row.updated_at):
            logger.critical(
                "outbox_row_stuck_sending",
                extra={"outbox_id": outbox_id, "attempts": row.attempts},
            )
        else:
            logger.warning(
                "outbox_send_skipped_in_flight",
                extra={"outbox_id": outbox_id, "attempts": row.attempts},
            )
        return None

    to_addrs, suppressed = await split_suppressed(session, list(row.to_addrs))
    to_addrs, opted_out = await split_opted_out(session, row.email_type, to_addrs)
    if not to_addrs:
        row.status = EmailStatus.SUPPRESSED
        row.last_error = _OPTED_OUT_ERROR if opted_out else _SUPPRESSED_ERROR
        row.dedup_key = None
        row.updated_at = _now()
        logger.warning(
            "email_skipped_suppressed",
            extra={
                "outbox_id": outbox_id,
                "to": mask_email(suppressed + opted_out),
                "reason": row.last_error,
            },
        )
        return None
    if suppressed or opted_out:
        row.to_addrs = to_addrs

    row.status = EmailStatus.SENDING
    row.attempts += 1
    row.updated_at = _now()
    return row


async def mark_sent(
    session: AsyncSession, row: EmailOutbox, provider_message_id: str | None
) -> None:
    """Record a successful send and bump the quota — in one transaction.

    The quota increment belongs here, not in a separate transaction after the
    send: when it lived on its own, a failed quota write raised, SQS
    redelivered, and the recipient got the email twice. Sharing this
    transaction means a failure leaves the row in SENDING, which
    ``claim_for_send`` refuses to resend — an under-counted quota (advisory,
    never enforced) instead of a duplicate email.
    """
    row.status = EmailStatus.SENT
    row.sent_at = _now()
    row.updated_at = row.sent_at
    row.provider_message_id = provider_message_id
    row.last_error = None
    await increment_and_alert(session)


async def mark_for_retry(session: AsyncSession, row: EmailOutbox, error: str) -> None:
    """Return a row to PENDING so an SQS redelivery can claim it again."""
    row.status = EmailStatus.PENDING
    row.last_error = error[:2000]
    row.updated_at = _now()


async def mark_failed(session: AsyncSession, row: EmailOutbox, error: str) -> None:
    """Park a row in FAILED — out of attempts, no further redelivery."""
    row.status = EmailStatus.FAILED
    row.last_error = error[:2000]
    row.updated_at = _now()
    logger.critical(
        "outbox_send_failed_permanently",
        extra={"outbox_id": row.id, "attempts": row.attempts},
    )


async def stale_pending_ids(
    session: AsyncSession, older_than: datetime, limit: int = 100
) -> list[int]:
    """PENDING rows whose SQS nudge never landed — the sweeper's work list.

    Keyed on ``updated_at``, not ``created_at``. For a row that was never
    nudged the two are identical, but ``mark_for_retry`` returns a row to
    PENDING without touching ``created_at`` — so on ``created_at`` every
    retried row is sweep-eligible on every pass, and the sweeper's nudge races
    the SQS redelivery that is already coming. ``updated_at`` gives the
    redelivery its full window before the backstop steps in, and matches
    ``stale_sending_ids``.
    """
    result = await session.execute(
        select(EmailOutbox.id)
        .where(
            EmailOutbox.status == EmailStatus.PENDING,
            EmailOutbox.updated_at < older_than,
        )
        .order_by(EmailOutbox.updated_at)
        .limit(limit)
    )
    return list(result.scalars().all())


async def stale_sending_ids(
    session: AsyncSession, older_than: datetime, limit: int = 100
) -> list[int]:
    """SENDING rows that never resolved — ambiguous, needs a human."""
    result = await session.execute(
        select(EmailOutbox.id)
        .where(
            EmailOutbox.status == EmailStatus.SENDING,
            EmailOutbox.updated_at < older_than,
        )
        .order_by(EmailOutbox.updated_at)
        .limit(limit)
    )
    return list(result.scalars().all())
