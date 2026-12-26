"""The suppression list: normalising, looking up, filtering and recording addresses."""

import logging

import pytest
from sqlalchemy import select

from rs_shared.core.services.email_suppression import (
    Suppression,
    normalize_email,
    split_suppressed,
    suppress,
    suppressed_reasons,
)
from rs_shared.enums import EmailSuppressionReason
from rs_shared.models import EmailSuppression

BOUNCE = EmailSuppressionReason.BOUNCE
COMPLAINT = EmailSuppressionReason.COMPLAINT


@pytest.mark.parametrize(
    ("raw", "normal"),
    [
        ("Dana@Example.COM", "dana@example.com"),
        ("  dana@example.com \n", "dana@example.com"),
        ("Dana Cohen <Dana@Example.com>", "dana@example.com"),
    ],
)
def test_normalize_email(raw, normal):
    assert normalize_email(raw) == normal


async def test_suppress_records_the_event_details(session):
    item = Suppression(
        email="Gone@Example.com",
        reason=BOUNCE,
        detail="NoEmail",
        diagnostic="smtp; 550 5.1.1 user unknown",
        feedback_id="fb-1",
        ses_message_id="ses-1",
    )

    assert await suppress(session, item) is True

    row = (await session.execute(select(EmailSuppression))).scalar_one()
    assert row.email == "gone@example.com"
    assert row.reason == BOUNCE
    assert (row.detail, row.diagnostic) == ("NoEmail", "smtp; 550 5.1.1 user unknown")
    assert (row.feedback_id, row.ses_message_id) == ("fb-1", "ses-1")


async def test_suppress_is_idempotent_and_keeps_the_first_reason(session):
    assert await suppress(session, Suppression("gone@example.com", BOUNCE)) is True
    assert await suppress(session, Suppression("GONE@example.com", COMPLAINT)) is False

    rows = (await session.execute(select(EmailSuppression))).scalars().all()
    assert [(r.email, r.reason) for r in rows] == [("gone@example.com", BOUNCE)]


async def test_suppress_skips_a_value_that_is_not_an_address(session, caplog):
    caplog.set_level(logging.WARNING)
    assert await suppress(session, Suppression("not-an-address", BOUNCE)) is False
    assert (await session.execute(select(EmailSuppression))).first() is None
    assert all("not-an-address" not in str(vars(r).values()) for r in caplog.records)


async def test_suppressed_reasons_matches_case_insensitively(session):
    await suppress(session, Suppression("gone@example.com", BOUNCE))
    await suppress(session, Suppression("spam@example.com", COMPLAINT))

    found = await suppressed_reasons(
        session, ["Gone@Example.com", "ok@example.com", "spam@example.com", ""]
    )

    assert found == {"gone@example.com": BOUNCE, "spam@example.com": COMPLAINT}
    assert await suppressed_reasons(session, []) == {}


async def test_split_keeps_order_and_form_and_logs_masked(session, caplog):
    caplog.set_level(logging.INFO)
    await suppress(session, Suppression("gone@example.com", BOUNCE))

    keep, dropped = await split_suppressed(
        session, ["a@example.com", "Gone@Example.com", "b@example.com"]
    )

    assert keep == ["a@example.com", "b@example.com"]
    assert dropped == ["Gone@Example.com"]
    [record] = [r for r in caplog.records if r.msg == "email_recipients_suppressed"]
    assert record.to == "Go***@Example.com"  # masked, never the raw address
    assert record.kept == 2
