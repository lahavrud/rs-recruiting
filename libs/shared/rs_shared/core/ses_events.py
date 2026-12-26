"""SES bounce and complaint events: parse them and suppress the addresses.

Configuration set ``rs-recruiting-prod`` publishes Bounce and Complaint events to
the SNS topic ``rs-recruiting-prod-ses-events`` (rs-recruiting-infra), which
delivers them to their own SQS queue (``SES_EVENTS_QUEUE_URL``). The worker polls
that queue and hands each body to ``handle_ses_event_message``.

The queue is not the task queue, on purpose: these bodies are SES's JSON, not
our ``task_contract`` format, so the task dispatcher would fail every one of them
and loop it into the DLQ. The queue the message came from is the dispatch.

What suppresses:

* a ``Permanent`` (hard) bounce: each ``bouncedRecipients`` address;
* a complaint: each ``complainedRecipients`` address, unless the feedback type
  is ``not-spam`` (the recipient took back an earlier complaint).

Everything else is acknowledged and ignored, with a log line: ``Transient`` and
``Undetermined`` bounces (soft bounces are out of scope; SES keeps retrying
them), other event types, and SNS subscription notices. A body that is not
JSON or lacks the fields SES always sends raises, so the message is redelivered
and lands in the DLQ for a human instead of being dropped.

Bodies arrive in an SNS envelope (``Type``/``Message``, raw delivery off) or
bare (raw delivery on); both are accepted, so the infra setting can change
without an app release.
"""

import json
import logging
from typing import Any

from rs_shared.core.infrastructure.database import async_session
from rs_shared.core.infrastructure.transactions import transactional
from rs_shared.core.services.email_suppression import Suppression, suppress
from rs_shared.enums import EmailSuppressionReason

logger = logging.getLogger(__name__)

# SNS message types that carry no SES event. The queue policy only lets our
# topic publish here, and an SQS subscription in the topic's own account needs
# no confirmation, so these are logged and dropped.
_SNS_NOTICES = frozenset({"SubscriptionConfirmation", "UnsubscribeConfirmation"})


class SesEventError(ValueError):
    """The body is not an SES event we can read. Never acked: it goes to the DLQ."""


def _load(text: Any, what: str) -> dict[str, Any]:
    if not isinstance(text, str):
        raise SesEventError(f"{what} is not a JSON string")
    try:
        value = json.loads(text)
    except json.JSONDecodeError as exc:
        raise SesEventError(f"{what} is not JSON") from exc
    if not isinstance(value, dict):
        raise SesEventError(f"{what} is not a JSON object")
    return value


def _unwrap(body: str) -> dict[str, Any] | None:
    """The SES event inside ``body``, or None for an SNS notice that carries none."""
    payload = _load(body, "message body")
    sns_type = payload.get("Type")
    if sns_type is None:
        return payload  # raw message delivery
    if sns_type in _SNS_NOTICES:
        logger.warning("ses_event_sns_notice_ignored", extra={"sns_type": sns_type})
        return None
    if sns_type != "Notification":
        raise SesEventError(f"unexpected SNS message type {sns_type!r}")
    return _load(payload.get("Message"), "SNS Message")


def _recipients(items: Any, key: str) -> list[dict[str, Any]]:
    if not isinstance(items, list) or not items:
        raise SesEventError(f"{key} is missing or empty")
    if not all(isinstance(i, dict) and i.get("emailAddress") for i in items):
        raise SesEventError(f"{key} has an entry without emailAddress")
    return items


def _bounce(event: dict[str, Any], message_id: str | None) -> list[Suppression]:
    bounce = event.get("bounce")
    if not isinstance(bounce, dict):
        raise SesEventError("Bounce event without a bounce object")
    bounce_type = bounce.get("bounceType")
    if bounce_type != "Permanent":
        logger.info(
            "ses_soft_bounce_ignored",
            extra={"bounce_type": bounce_type, "subtype": bounce.get("bounceSubType")},
        )
        return []
    return [
        Suppression(
            email=r["emailAddress"],
            reason=EmailSuppressionReason.BOUNCE,
            detail=bounce.get("bounceSubType"),
            diagnostic=r.get("diagnosticCode"),
            feedback_id=bounce.get("feedbackId"),
            ses_message_id=message_id,
        )
        for r in _recipients(bounce.get("bouncedRecipients"), "bouncedRecipients")
    ]


def _complaint(event: dict[str, Any], message_id: str | None) -> list[Suppression]:
    complaint = event.get("complaint")
    if not isinstance(complaint, dict):
        raise SesEventError("Complaint event without a complaint object")
    feedback_type = complaint.get("complaintFeedbackType")
    if feedback_type == "not-spam":
        logger.info("ses_not_spam_feedback_ignored")
        return []
    return [
        Suppression(
            email=r["emailAddress"],
            reason=EmailSuppressionReason.COMPLAINT,
            detail=feedback_type or complaint.get("complaintSubType"),
            feedback_id=complaint.get("feedbackId"),
            ses_message_id=message_id,
        )
        for r in _recipients(
            complaint.get("complainedRecipients"), "complainedRecipients"
        )
    ]


def parse_ses_event(body: str) -> list[Suppression]:
    """The addresses to suppress for one queue message; empty when it suppresses none.

    Raises ``SesEventError`` for a body that is not a readable SES event.
    """
    event = _unwrap(body)
    if event is None:
        return []
    # ``eventType`` with configuration-set event publishing (ours);
    # ``notificationType`` with identity notifications, accepted the same.
    event_type = event.get("eventType") or event.get("notificationType")
    mail = event.get("mail")
    message_id = mail.get("messageId") if isinstance(mail, dict) else None
    if event_type == "Bounce":
        return _bounce(event, message_id)
    if event_type == "Complaint":
        return _complaint(event, message_id)
    if not event_type:
        raise SesEventError("no eventType or notificationType")
    logger.info("ses_event_ignored", extra={"event_type": event_type})
    return []


async def handle_ses_event_message(body: str) -> int:
    """Suppress the addresses in one queue message. Returns how many were new.

    Idempotent: ``suppress`` skips an address already on the list, so an
    at-least-once redelivery changes nothing. All of a message's addresses are
    written in one transaction; an exception propagates, so the message is
    redelivered rather than acked.
    """
    items = parse_ses_event(body)
    if not items:
        return 0
    async with async_session() as session:
        async with transactional(session):
            added = [await suppress(session, item) for item in items]
    return sum(added)
