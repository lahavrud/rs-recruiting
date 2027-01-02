"""Tests for the candidates page's last activity (admin/_candidate_activity.py)."""

from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from rs_shared.models import AuditLog, CandidateProfile
from rs_shared.services.admin._candidate_activity import (
    join_activity,
    last_activity_of,
)
from rs_shared.services.admin.resume_access import RESUME_VIEW

NOW = datetime(2026, 12, 1, 12, 0, tzinfo=timezone.utc)
SIGNED_UP = NOW - timedelta(days=60)


async def _activity_of(session: AsyncSession, action: str) -> datetime:
    """The last activity of a person whose one audit row, today, is ``action``."""
    person = CandidateProfile(
        full_name="דנה", email="dana@test.com", created_at=SIGNED_UP
    )
    session.add(person)
    await session.flush()
    session.add(
        AuditLog(
            action=action,
            target_type="CandidateProfile",
            target_id=person.id,
            created_at=NOW,
        )
    )
    await session.flush()
    stmt = join_activity(
        select(last_activity_of()).where(CandidateProfile.id == person.id)  # pyright: ignore[reportArgumentType]
    )
    return (await session.execute(stmt)).scalar_one()


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "action",
    [
        "candidate.profile_update",
        "candidate.resume_replace",
        "candidate.consent",
        "candidate.data_export_request",
        "account_deletion_requested",
    ],
)
async def test_the_persons_own_actions_are_activity(session: AsyncSession, action: str):
    assert await _activity_of(session, action) == NOW


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "action", [RESUME_VIEW, "candidate.delete", "candidate.purge", "user.login"]
)
async def test_reading_a_record_or_the_teams_actions_are_not_activity(
    session: AsyncSession, action: str
):
    """An admin opening a CV must not move the person up "latest activity"."""
    assert await _activity_of(session, action) == SIGNED_UP
