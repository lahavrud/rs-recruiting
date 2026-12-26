"""SES bounce and complaint events: what suppresses, what is ignored, what fails.

The Bounce, Complaint and Delivery payloads are AWS's own examples for
configuration-set event publishing ("Examples of event data that Amazon SES
publishes to Amazon SNS", SES Developer Guide), copied verbatim. The SNS
envelope is AWS's example of an SNS message delivered to SQS with raw message
delivery off ("Amazon SQS message format", SNS Developer Guide), with its
``Message`` replaced by an SES event. AWS publishes no transient-bounce example:
``_transient_bounce`` is the Bounce example with only ``bounceType`` and
``bounceSubType`` changed to the documented ``Transient`` / ``MailboxFull``.
"""

import copy
import json

import pytest
from sqlalchemy import select

from rs_shared.core import ses_events
from rs_shared.core.ses_events import (
    SesEventError,
    handle_ses_event_message,
    parse_ses_event,
)
from rs_shared.enums import EmailSuppressionReason
from rs_shared.models import EmailSuppression

_MAIL_HEADERS_BOUNCE = [
    {"name": "From", "value": "Sender Name <sender@example.com>"},
    {"name": "To", "value": "recipient@example.com"},
    {"name": "Subject", "value": "Message sent from Amazon SES"},
    {"name": "MIME-Version", "value": "1.0"},
    {
        "name": "Content-Type",
        "value": 'multipart/alternative; boundary="----=_Part_7307378_1629847660.1516840721503"',  # noqa: E501 (verbatim AWS sample)
    },
]

SES_BOUNCE = {
    "eventType": "Bounce",
    "bounce": {
        "bounceType": "Permanent",
        "bounceSubType": "General",
        "bouncedRecipients": [
            {
                "emailAddress": "recipient@example.com",
                "action": "failed",
                "status": "5.1.1",
                "diagnosticCode": "smtp; 550 5.1.1 user unknown",
            }
        ],
        "timestamp": "2017-08-05T00:41:02.669Z",
        "feedbackId": "01000157c44f053b-61b59c11-9236-11e6-8f96-7be8aexample-000000",
        "remoteMtaIp": "192.0.2.1",
        "reportingMTA": "dsn; mta.example.com",
    },
    "mail": {
        "timestamp": "2017-08-05T00:40:02.012Z",
        "source": "Sender Name <sender@example.com>",
        "sourceArn": "arn:aws:ses:us-east-1:123456789012:identity/sender@example.com",
        "sendingAccountId": "123456789012",
        "messageId": "EXAMPLE7c191be45-e9aedb9a-02f9-4d12-a87d-dd0099a07f8a-000000",
        "destination": ["recipient@example.com"],
        "headersTruncated": False,
        "headers": _MAIL_HEADERS_BOUNCE,
        "commonHeaders": {
            "from": ["Sender Name <sender@example.com>"],
            "to": ["recipient@example.com"],
            "messageId": "EXAMPLE7c191be45-e9aedb9a-02f9-4d12-a87d-dd0099a07f8a-000000",
            "subject": "Message sent from Amazon SES",
        },
        "tags": {
            "ses:configuration-set": ["ConfigSet"],
            "ses:source-ip": ["192.0.2.0"],
            "ses:from-domain": ["example.com"],
            "ses:caller-identity": ["ses_user"],
        },
    },
}

SES_COMPLAINT = {
    "eventType": "Complaint",
    "complaint": {
        "complainedRecipients": [{"emailAddress": "recipient@example.com"}],
        "timestamp": "2017-08-05T00:41:02.669Z",
        "feedbackId": "01000157c44f053b-61b59c11-9236-11e6-8f96-7be8aexample-000000",
        "userAgent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/60.0.3112.90 Safari/537.36",  # noqa: E501 (verbatim AWS sample)
        "complaintFeedbackType": "abuse",
        "arrivalDate": "2017-08-05T00:41:02.669Z",
    },
    "mail": {
        "timestamp": "2017-08-05T00:40:01.123Z",
        "source": "Sender Name <sender@example.com>",
        "sourceArn": "arn:aws:ses:us-east-1:123456789012:identity/sender@example.com",
        "sendingAccountId": "123456789012",
        "messageId": "EXAMPLE7c191be45-e9aedb9a-02f9-4d12-a87d-dd0099a07f8a-000000",
        "destination": ["recipient@example.com"],
        "headersTruncated": False,
        "headers": [
            {"name": "From", "value": "Sender Name <sender@example.com>"},
            {"name": "To", "value": "recipient@example.com"},
            {"name": "Subject", "value": "Message sent from Amazon SES"},
            {"name": "MIME-Version", "value": "1.0"},
            {
                "name": "Content-Type",
                "value": 'multipart/alternative; boundary="----=_Part_7298998_679725522.1516840859643"',  # noqa: E501 (verbatim AWS sample)
            },
        ],
        "commonHeaders": {
            "from": ["Sender Name <sender@example.com>"],
            "to": ["recipient@example.com"],
            "messageId": "EXAMPLE7c191be45-e9aedb9a-02f9-4d12-a87d-dd0099a07f8a-000000",
            "subject": "Message sent from Amazon SES",
        },
        "tags": {
            "ses:configuration-set": ["ConfigSet"],
            "ses:source-ip": ["192.0.2.0"],
            "ses:from-domain": ["example.com"],
            "ses:caller-identity": ["ses_user"],
        },
    },
}

SES_DELIVERY = {
    "eventType": "Delivery",
    "mail": {
        "timestamp": "2016-10-19T23:20:52.240Z",
        "source": "sender@example.com",
        "sourceArn": "arn:aws:ses:us-east-1:123456789012:identity/sender@example.com",
        "sendingAccountId": "123456789012",
        "messageId": "EXAMPLE7c191be45-e9aedb9a-02f9-4d12-a87d-dd0099a07f8a-000000",
        "destination": ["recipient@example.com"],
        "headersTruncated": False,
        "headers": [
            {"name": "From", "value": "sender@example.com"},
            {"name": "To", "value": "recipient@example.com"},
            {"name": "Subject", "value": "Message sent from Amazon SES"},
            {"name": "MIME-Version", "value": "1.0"},
            {"name": "Content-Type", "value": "text/html; charset=UTF-8"},
            {"name": "Content-Transfer-Encoding", "value": "7bit"},
        ],
        "commonHeaders": {
            "from": ["sender@example.com"],
            "to": ["recipient@example.com"],
            "messageId": "EXAMPLE7c191be45-e9aedb9a-02f9-4d12-a87d-dd0099a07f8a-000000",
            "subject": "Message sent from Amazon SES",
        },
        "tags": {
            "ses:configuration-set": ["ConfigSet"],
            "ses:source-ip": ["192.0.2.0"],
            "ses:from-domain": ["example.com"],
            "ses:caller-identity": ["ses_user"],
            "ses:outgoing-ip": ["192.0.2.0"],
            "myCustomTag1": ["myCustomTagValue1"],
            "myCustomTag2": ["myCustomTagValue2"],
        },
    },
    "delivery": {
        "timestamp": "2016-10-19T23:21:04.133Z",
        "processingTimeMillis": 11893,
        "recipients": ["recipient@example.com"],
        "smtpResponse": "250 2.6.0 Message received",
        "remoteMtaIp": "123.456.789.012",
        "reportingMTA": "mta.example.com",
    },
}

MESSAGE_ID = SES_BOUNCE["mail"]["messageId"]


def _sns(event: dict, sns_type: str = "Notification") -> str:
    """``event`` as SNS delivers it to SQS with raw message delivery off."""
    return json.dumps(
        {
            "Type": sns_type,
            "MessageId": "dc1e94d9-56c5-5e96-808d-cc7f68faa162",
            "TopicArn": "arn:aws:sns:us-east-2:111122223333:ExampleTopic1",
            "Subject": "TestSubject",
            "Message": json.dumps(event),
            "Timestamp": "2021-02-16T21:41:19.978Z",
            "SignatureVersion": "1",
            "Signature": "EXAMPLEpH+..",
            "SigningCertURL": "https://sns.us-east-2.amazonaws.com/SimpleNotificationService-0000000000000000000000.pem",
            "UnsubscribeURL": "https://sns.us-east-2.amazonaws.com/?Action=Unsubscribe&SubscriptionArn=arn:aws:sns:us-east-2:111122223333:ExampleTopic1:e1039402-24e7-40a3-a0d4-797da162b297",
        }
    )


def _transient_bounce() -> dict:
    event = copy.deepcopy(SES_BOUNCE)
    event["bounce"]["bounceType"] = "Transient"
    event["bounce"]["bounceSubType"] = "MailboxFull"
    return event


# ---------------------------------------------------------------------------
# Parsing
# ---------------------------------------------------------------------------


@pytest.mark.parametrize("wrap", [_sns, json.dumps], ids=["sns-envelope", "raw"])
def test_hard_bounce_suppresses_the_recipient_with_its_diagnostic(wrap):
    [item] = parse_ses_event(wrap(SES_BOUNCE))

    assert item.email == "recipient@example.com"
    assert item.reason == EmailSuppressionReason.BOUNCE
    assert item.detail == "General"
    assert item.diagnostic == "smtp; 550 5.1.1 user unknown"
    assert item.feedback_id == SES_BOUNCE["bounce"]["feedbackId"]
    assert item.ses_message_id == MESSAGE_ID


@pytest.mark.parametrize("wrap", [_sns, json.dumps], ids=["sns-envelope", "raw"])
def test_complaint_suppresses_the_recipient(wrap):
    [item] = parse_ses_event(wrap(SES_COMPLAINT))

    assert item.email == "recipient@example.com"
    assert item.reason == EmailSuppressionReason.COMPLAINT
    assert item.detail == "abuse"
    assert item.diagnostic is None
    assert item.ses_message_id == MESSAGE_ID


def test_every_bounced_recipient_is_suppressed():
    event = copy.deepcopy(SES_BOUNCE)
    event["bounce"]["bouncedRecipients"].append(
        {"emailAddress": "other@example.com", "status": "5.1.1"}
    )

    emails = [i.email for i in parse_ses_event(_sns(event))]

    assert emails == ["recipient@example.com", "other@example.com"]


def test_transient_bounce_is_ignored():
    assert parse_ses_event(_sns(_transient_bounce())) == []


def test_undetermined_bounce_is_ignored():
    event = copy.deepcopy(SES_BOUNCE)
    event["bounce"]["bounceType"] = "Undetermined"
    event["bounce"]["bounceSubType"] = "Undetermined"
    assert parse_ses_event(_sns(event)) == []


def test_not_spam_feedback_is_ignored():
    event = copy.deepcopy(SES_COMPLAINT)
    event["complaint"]["complaintFeedbackType"] = "not-spam"
    assert parse_ses_event(_sns(event)) == []


def test_complaint_without_feedback_type_still_suppresses():
    """Feedback type is optional in SES's complaint object; the subtype stands in."""
    event = copy.deepcopy(SES_COMPLAINT)
    del event["complaint"]["complaintFeedbackType"]
    event["complaint"]["complaintSubType"] = "OnAccountSuppressionList"

    [item] = parse_ses_event(_sns(event))

    assert item.detail == "OnAccountSuppressionList"


def test_other_event_types_are_ignored():
    assert parse_ses_event(_sns(SES_DELIVERY)) == []


def test_identity_notification_format_is_read_too():
    """Identity notifications name the type ``notificationType``, not ``eventType``."""
    event = copy.deepcopy(SES_BOUNCE)
    event["notificationType"] = event.pop("eventType")
    assert [i.email for i in parse_ses_event(_sns(event))] == ["recipient@example.com"]


@pytest.mark.parametrize(
    "sns_type", ["SubscriptionConfirmation", "UnsubscribeConfirmation"]
)
def test_sns_subscription_notices_are_acked_and_ignored(sns_type):
    assert parse_ses_event(_sns({}, sns_type=sns_type)) == []


@pytest.mark.parametrize(
    "body",
    [
        "not json",
        "[]",
        json.dumps({"mail": {}}),  # no event type
        json.dumps({"Type": "Notification", "Message": "not json"}),
        json.dumps({"Type": "Notification"}),  # no Message
        json.dumps({"Type": "SomethingNew", "Message": "{}"}),
        json.dumps({"eventType": "Bounce"}),  # no bounce object
        json.dumps({"eventType": "Complaint", "complaint": "x"}),
        json.dumps({"eventType": "Bounce", "bounce": {"bounceType": "Permanent"}}),
        json.dumps(
            {
                "eventType": "Complaint",
                "complaint": {"complainedRecipients": [{"status": "x"}]},
            }
        ),
    ],
)
def test_unreadable_body_raises_so_the_message_goes_to_the_dlq(body):
    with pytest.raises(SesEventError):
        parse_ses_event(body)


# ---------------------------------------------------------------------------
# Handling: writes the list, idempotently
# ---------------------------------------------------------------------------


@pytest.fixture
def events_db(session_local_factory, monkeypatch):
    """The handler opens its own session (it runs in the worker): use the test DB."""
    monkeypatch.setattr(ses_events, "async_session", session_local_factory)


async def _rows(session) -> list[EmailSuppression]:
    return list((await session.execute(select(EmailSuppression))).scalars().all())


async def test_hard_bounce_is_recorded_once_however_often_it_is_delivered(
    session, events_db
):
    body = _sns(SES_BOUNCE)

    assert await handle_ses_event_message(body) == 1
    assert await handle_ses_event_message(body) == 0  # SQS redelivery

    [row] = await _rows(session)
    assert row.email == "recipient@example.com"
    assert row.reason == EmailSuppressionReason.BOUNCE
    assert row.detail == "General"
    assert row.diagnostic == "smtp; 550 5.1.1 user unknown"
    assert row.ses_message_id == MESSAGE_ID


async def test_complaint_after_bounce_keeps_the_first_reason(session, events_db):
    await handle_ses_event_message(_sns(SES_BOUNCE))
    assert await handle_ses_event_message(_sns(SES_COMPLAINT)) == 0

    [row] = await _rows(session)
    assert row.reason == EmailSuppressionReason.BOUNCE


async def test_ignored_events_write_nothing(session, events_db):
    assert await handle_ses_event_message(_sns(_transient_bounce())) == 0
    assert await handle_ses_event_message(_sns(SES_DELIVERY)) == 0
    assert await _rows(session) == []


async def test_unreadable_body_raises_and_writes_nothing(session, events_db):
    with pytest.raises(SesEventError):
        await handle_ses_event_message("not json")
    assert await _rows(session) == []
