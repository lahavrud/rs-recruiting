"""The app's email suppression list: look up, filter and record suppressed addresses.

Framework-free and SQS-free, like ``email_outbox``: the outbox calls
``split_suppressed`` when it inserts a row and when it claims one for sending,
and the SES event consumer (``core/ses_events.py``) calls ``suppress``.
"""

import logging
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import datetime, timezone
from email.utils import parseaddr

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from rs_shared.core.utils import mask_email
from rs_shared.enums import EmailSuppressionReason
from rs_shared.models import EmailSuppression

logger = logging.getLogger(__name__)


def normalize_email(address: str) -> str:
    """The form an address is stored and compared in: bare, stripped, lower-case.

    Accepts a display-name form ("Dana <dana@example.com>") too. The local part
    is case-sensitive in theory, but no mailbox provider we send to treats it so,
    and the app stores addresses as users typed them.
    """
    _, bare = parseaddr(address)
    return (bare or address).strip().lower()


@dataclass(frozen=True)
class Suppression:
    """One address to suppress, as parsed from an SES event."""

    email: str
    reason: EmailSuppressionReason
    detail: str | None = None
    diagnostic: str | None = None
    feedback_id: str | None = None
    ses_message_id: str | None = None


async def suppressed_reasons(
    session: AsyncSession, addresses: Iterable[str]
) -> dict[str, EmailSuppressionReason]:
    """Map each suppressed address among ``addresses`` (normalised) to its reason.

    One query, however many addresses: list endpoints pass a whole page.
    """
    wanted = {normalize_email(a) for a in addresses if a}
    if not wanted:
        return {}
    rows = await session.execute(
        select(EmailSuppression.email, EmailSuppression.reason).where(
            EmailSuppression.email.in_(wanted)  # pyright: ignore[reportAttributeAccessIssue]
        )
    )
    return {email: EmailSuppressionReason(reason) for email, reason in rows.all()}


async def split_suppressed(
    session: AsyncSession, addresses: list[str]
) -> tuple[list[str], list[str]]:
    """Split ``addresses`` into (sendable, suppressed), keeping order and form."""
    suppressed = await suppressed_reasons(session, addresses)
    keep = [a for a in addresses if normalize_email(a) not in suppressed]
    dropped = [a for a in addresses if normalize_email(a) in suppressed]
    if dropped:
        logger.info(
            "email_recipients_suppressed",
            extra={"to": mask_email(dropped), "kept": len(keep)},
        )
    return keep, dropped


async def suppress(session: AsyncSession, item: Suppression) -> bool:
    """Record ``item``; True if new, False if the address was already suppressed.

    ``ON CONFLICT DO NOTHING`` on the address, so a redelivered SES event (SQS is
    at-least-once) or a second bounce for the same address is a no-op, and the
    first reason recorded stays. Runs in the caller's transaction.
    """
    email = normalize_email(item.email)
    if "@" not in email:
        logger.warning("email_suppression_skipped_invalid", extra={"to": "***"})
        return False
    stmt = (
        pg_insert(EmailSuppression.__table__)
        .values(
            email=email,
            reason=item.reason.value,
            detail=item.detail,
            diagnostic=item.diagnostic,
            feedback_id=item.feedback_id,
            ses_message_id=item.ses_message_id,
            created_at=datetime.now(timezone.utc),
        )
        .on_conflict_do_nothing(index_elements=["email"])
        .returning(EmailSuppression.__table__.c.id)
    )
    added = (await session.execute(stmt)).scalar_one_or_none() is not None
    logger.info(
        "email_address_suppressed" if added else "email_address_already_suppressed",
        extra={"to": mask_email(email), "reason": item.reason.value},
    )
    return added
