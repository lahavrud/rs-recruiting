"""The app's own email suppression list: addresses SES told us to stop emailing.

One row per address, written by the worker when SES reports a permanent bounce
or a complaint (``core/ses_events.py``). ``queue_email`` and the outbox's send
claim skip a suppressed address, so no email goes to it again from the app.
SES's account-level suppression list blocks repeat sends at SES as well; this
table is the app's record of it, which AWS expects a sender to keep, and what
the admin UI reads to show an address as undeliverable.

``email`` is stored normalised (stripped, lower-cased) and is unique, so a
redelivered event is a no-op (``ON CONFLICT DO NOTHING``). There is no
unsuppress UI: removing a row is a manual step (``docs/runbooks/email-suppression.md``).

``reason`` is Text, like ``email_outbox.status``, so a later reason needs no
type migration.
"""

from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy import DateTime, Text
from sqlmodel import Column, Field, SQLModel

from rs_shared.enums import EmailSuppressionReason


class EmailSuppression(SQLModel, table=True):
    """One address the app no longer emails, and why."""

    __tablename__ = "email_suppression"

    id: int | None = Field(default=None, primary_key=True)
    email: str = Field(sa_column=Column(Text, nullable=False, unique=True))
    reason: EmailSuppressionReason = Field(sa_column=Column(Text, nullable=False))
    # bounceSubType ("General", "NoEmail", ...) or complaintFeedbackType ("abuse").
    detail: str | None = Field(default=None, sa_column=Column(Text, nullable=True))
    # The bounce's diagnostic ("smtp; 550 5.1.1 user unknown"), for support.
    diagnostic: str | None = Field(default=None, sa_column=Column(Text, nullable=True))
    # SES's feedbackId for the bounce or complaint.
    feedback_id: str | None = Field(default=None, sa_column=Column(Text, nullable=True))
    # SES's own MessageId of the email that bounced (``mail.messageId`` in the
    # event), not one of ours: the id SESv2 SendEmail returned, which the outbox
    # stored as ``email_outbox.provider_message_id``. Join on it to find the email.
    ses_message_id: str | None = Field(
        default=None, sa_column=Column(Text, nullable=True)
    )
    created_at: datetime = Field(
        default_factory=lambda: datetime.now(timezone.utc),
        sa_column=Column(DateTime(timezone=True), nullable=False),
    )
