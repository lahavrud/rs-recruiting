"""Tests for the admin's person search (services/admin/candidate_search.py)."""

from collections.abc import Awaitable, Callable

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from rs_shared.enums import ApplicationStatus, JobStatus
from rs_shared.models import Application, CandidateProfile, CompanyProfile, Job
from rs_shared.services.admin.candidate_search import SEARCH_LIMIT, search_candidates
from rs_shared.services.utils.candidate_profiles import scrub_candidate_pii


async def _person(
    session: AsyncSession, name: str, email: str, phone: str | None = None
) -> CandidateProfile:
    person = CandidateProfile(full_name=name, email=email, phone=phone)
    session.add(person)
    await session.flush()
    return person


@pytest.mark.asyncio
async def test_finds_by_part_of_the_name(session: AsyncSession):
    noa = await _person(session, "נועה כהן", "noa@test.com")
    await _person(session, "דן לוי", "dan@test.com")

    noa.resume_path = "resumes/noa.pdf"
    await session.flush()

    hits = await search_candidates(session, "כה")

    assert [(h.id, h.resume_path) for h in hits] == [(noa.id, "resumes/noa.pdf")]


@pytest.mark.asyncio
async def test_finds_by_phone_typed_any_way(session: AsyncSession):
    """The phone rule is the lists' one: digits only, +972 read as a leading 0."""
    stored_local = await _person(session, "א", "a@test.com", "050-123-4567")
    stored_intl = await _person(session, "ב", "b@test.com", "+972 52-765-4321")

    assert [h.id for h in await search_candidates(session, "+972 50 1234567")] == [
        stored_local.id
    ]
    assert [h.id for h in await search_candidates(session, "0527654321")] == [
        stored_intl.id
    ]
    assert [h.id for h in await search_candidates(session, "123-45")] == [
        stored_local.id
    ]


@pytest.mark.asyncio
async def test_never_returns_a_deleted_candidate(session: AsyncSession):
    gone = await _person(session, "נועה כהן", "noa@test.com", "050-1234567")
    scrub_candidate_pii(gone)
    await session.flush()

    assert await search_candidates(session, "מחוק") == []
    assert await search_candidates(session, "deleted") == []


@pytest.mark.asyncio
async def test_orders_by_name_and_caps_the_list(session: AsyncSession):
    for i in reversed(range(SEARCH_LIMIT + 2)):
        await _person(session, f"כהן {i:02d}", f"p{i}@test.com")

    hits = await search_candidates(session, "כהן")

    assert len(hits) == SEARCH_LIMIT
    assert [h.full_name for h in hits] == [f"כהן {i:02d}" for i in range(SEARCH_LIMIT)]


@pytest.mark.asyncio
async def test_blank_query_finds_no_one(session: AsyncSession):
    await _person(session, "נועה כהן", "noa@test.com")

    assert await search_candidates(session, "   ") == []


@pytest.mark.asyncio
async def test_lists_each_persons_applications_newest_first(
    session: AsyncSession,
    company_profile: CompanyProfile,
    make_job: Callable[..., Job],
    make_application: Callable[..., Awaitable[Application]],
):
    first_job = make_job(company_profile.id, JobStatus.PUBLISHED, title="טכנאי")
    second_job = make_job(company_profile.id, JobStatus.PUBLISHED, title="מתקין")
    session.add_all([first_job, second_job])
    await session.flush()
    older = await make_application(session, first_job.id, "noa@test.com")
    newer = Application(
        job_id=second_job.id,
        candidate_id=older.candidate_id,
        status=ApplicationStatus.PENDING_CONTACT,
    )
    session.add(newer)
    await session.flush()
    other = await make_application(session, first_job.id, "other@test.com")

    hits = await search_candidates(session, "noa@")

    assert len(hits) == 1
    assert [(a.id, a.job_id, a.job_title, a.status) for a in hits[0].applications] == [
        (newer.id, second_job.id, "מתקין", ApplicationStatus.PENDING_CONTACT),
        (older.id, first_job.id, "טכנאי", ApplicationStatus.PENDING_ADMIN_REVIEW),
    ]
    assert other.id not in {a.id for a in hits[0].applications}
