"""Unit tests for the admin company page service."""

from collections.abc import Awaitable, Callable
from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from rs_shared.enums import ApplicationStatus, JobStatus, UserRole
from rs_shared.models import ActivationToken, Application, CompanyProfile, Job, User
from rs_shared.services.admin.company_page import get_company_page
from rs_shared.services.exceptions import CompanyNotFoundError

NOW = datetime(2026, 12, 26, 12, tzinfo=timezone.utc)


def _profile(user_id: int | None, name: str = "מגן אבטחה") -> CompanyProfile:
    return CompanyProfile(
        user_id=user_id,
        name=name,
        company_id="123456789",
        address="הרצל 1, תל אביב",
        contact_email=f"contact{abs(hash(name))}@example.com",
        contact_first_name="דנה",
        contact_last_name="לוי",
        contact_mobile_phone="0501234567",
    )


async def _company(
    session: AsyncSession, *, active: bool | None, link_expires: datetime | None = None
) -> CompanyProfile:
    """A company with no user (active=None), or a COMPANY user (active or not),
    optionally holding an unused activation link that expires at *link_expires*."""
    user_id = None
    if active is not None:
        user = User(
            email=f"u{datetime.now().timestamp()}@example.com",
            hashed_password="x",
            role=UserRole.COMPANY,
            is_active=active,
        )
        session.add(user)
        await session.flush()
        user_id = user.id
        if link_expires is not None:
            session.add(
                ActivationToken(
                    token_hash=f"t{user_id}", user_id=user_id, expires_at=link_expires
                )
            )
    profile = _profile(user_id)
    session.add(profile)
    await session.flush()
    return profile


@pytest.mark.asyncio
async def test_unknown_profile_raises(session: AsyncSession):
    with pytest.raises(CompanyNotFoundError):
        await get_company_page(session, 999_999, now=NOW)


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("active", "link", "state"),
    [
        (None, None, "no_account"),
        (True, None, "active"),
        (False, None, "awaiting_approval"),
        (False, NOW + timedelta(hours=1), "invited"),
        (False, NOW - timedelta(hours=1), "link_expired"),
    ],
)
async def test_account_state(
    session: AsyncSession, active: bool | None, link: datetime | None, state: str
):
    company = await _company(session, active=active, link_expires=link)
    assert company.id is not None
    page = await get_company_page(session, company.id, now=NOW)
    assert page.account == state
    assert page.delete_impact.users == (0 if active is None else 1)


@pytest.mark.asyncio
async def test_jobs_newest_first_and_the_delete_counts_every_application(
    session: AsyncSession,
    make_job: Callable[..., Job],
    make_application: Callable[..., Awaitable[Application]],
):
    company = await _company(session, active=True)
    other = _profile(None, name="אחרת")
    session.add(other)
    await session.flush()
    assert company.id is not None and other.id is not None

    old = make_job(
        company.id, JobStatus.CLOSED, title="ישנה", created_at=NOW - timedelta(days=9)
    )
    new = make_job(
        company.id,
        JobStatus.PUBLISHED,
        title="חדשה",
        created_at=NOW - timedelta(days=1),
        published_at=NOW - timedelta(hours=20),
    )
    theirs = make_job(other.id, JobStatus.PUBLISHED, title="של אחרים")
    session.add_all([old, new, theirs])
    await session.flush()
    assert old.id and new.id and theirs.id
    # Closed and declined applications are deleted too, so they count.
    await make_application(
        session, old.id, "a@example.com", ApplicationStatus.REJECTED_BY_ADMIN
    )
    await make_application(session, new.id, "b@example.com")
    await make_application(
        session, new.id, "c@example.com", ApplicationStatus.WITHDRAWN
    )
    await make_application(session, theirs.id, "d@example.com")

    page = await get_company_page(session, company.id, now=NOW)

    assert [j.title for j in page.jobs] == ["חדשה", "ישנה"]
    assert page.jobs[0].status == JobStatus.PUBLISHED
    assert page.jobs[0].published_at == NOW - timedelta(hours=20)
    assert page.jobs[1].published_at is None
    assert page.delete_impact.model_dump() == {"jobs": 2, "applications": 3, "users": 1}
    assert page.profile.name == "מגן אבטחה"
