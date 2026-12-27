"""Unit tests for the admin per-job application counts service."""

from collections.abc import Callable
from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import event
from sqlalchemy.ext.asyncio import AsyncSession

from rs_shared.enums import ACTIVE_APPLICATION_STATUSES, ApplicationStatus, JobStatus
from rs_shared.models import Application, CandidateProfile, CompanyProfile, Job
from rs_shared.services.admin.job_application_counts import (
    STALE_JOB_AFTER_DAYS,
    _is_stale,
    get_job_application_counts,
)

S = ApplicationStatus
BASE = datetime(2026, 1, 1, tzinfo=timezone.utc)


async def _job(
    session: AsyncSession,
    make_job: Callable[..., Job],
    company: CompanyProfile,
    title: str,
    status: JobStatus = JobStatus.PUBLISHED,
    *,
    created_at: datetime | None = None,
    published_at: datetime | None = None,
) -> Job:
    """A job; a backdated published one went live when it was created unless
    *published_at* says otherwise (left out, the trigger would stamp it now)."""
    assert company.id is not None
    extra: dict[str, datetime] = {}
    if created_at is not None:
        extra["created_at"] = created_at
    if status == JobStatus.PUBLISHED and (published_at or created_at):
        extra["published_at"] = published_at or created_at  # pyright: ignore[reportArgumentType]
    job = make_job(company.id, status, title=title, **extra)
    session.add(job)
    await session.flush()
    return job


async def _app(
    session: AsyncSession,
    job: Job,
    status: ApplicationStatus,
    *,
    name: str = "מועמד",
    age_days: int = 0,
    deleted: bool = False,
) -> Application:
    """Application *age_days* after BASE (larger = newer), for a fresh candidate."""
    candidate = CandidateProfile(
        full_name=name,
        email=f"c{datetime.now().timestamp()}-{name}-{age_days}@example.com",
        phone="050-0000000",
        deleted_at=BASE if deleted else None,
    )
    session.add(candidate)
    await session.flush()
    application = Application(
        job_id=job.id,
        candidate_id=candidate.id,
        status=status,
        created_at=BASE + timedelta(days=age_days),
    )
    session.add(application)
    await session.flush()
    return application


@pytest.mark.asyncio
async def test_counts_per_status_with_zeros(
    session: AsyncSession, company_with_user: CompanyProfile, make_job
):
    job = await _job(session, make_job, company_with_user, "A")
    await _app(session, job, S.PENDING_ADMIN_REVIEW)
    await _app(session, job, S.PENDING_ADMIN_REVIEW)
    await _app(session, job, S.INTERVIEWING)

    [item] = await get_job_application_counts(session)

    assert item.job_id == job.id
    assert item.company_name == "Test Company"
    assert item.company_id == company_with_user.id
    assert set(item.counts) == set(ACTIVE_APPLICATION_STATUSES)
    assert item.counts[S.PENDING_ADMIN_REVIEW] == 2
    assert item.counts[S.INTERVIEWING] == 1
    assert sum(item.counts.values()) == 3
    assert item.counts[S.OFFER] == 0


@pytest.mark.asyncio
async def test_inactive_statuses_not_counted(
    session: AsyncSession, company_with_user: CompanyProfile, make_job
):
    job = await _job(session, make_job, company_with_user, "A")
    inactive = [s for s in ApplicationStatus if s not in ACTIVE_APPLICATION_STATUSES]
    assert S.WITHDRAWN in inactive and S.JOB_CLOSED in inactive
    for status in inactive:
        await _app(session, job, status)
    await _app(session, job, S.OFFER)

    [item] = await get_job_application_counts(session)

    assert set(item.counts) == set(ACTIVE_APPLICATION_STATUSES)
    assert item.counts[S.OFFER] == 1
    assert sum(item.counts.values()) == 1


@pytest.mark.asyncio
async def test_tombstoned_candidates_excluded(
    session: AsyncSession, company_with_user: CompanyProfile, make_job
):
    job = await _job(session, make_job, company_with_user, "A")
    await _app(session, job, S.PENDING_ADMIN_REVIEW, name="live")
    await _app(session, job, S.PENDING_ADMIN_REVIEW, name="gone", deleted=True)
    await _app(session, job, S.OFFER, deleted=True)

    [item] = await get_job_application_counts(session)

    assert item.counts[S.PENDING_ADMIN_REVIEW] == 1
    assert item.counts[S.OFFER] == 0
    assert [c.full_name for c in item.new_candidates] == ["live"]


@pytest.mark.asyncio
async def test_every_job_listed_whatever_its_status(
    session: AsyncSession, company_with_user: CompanyProfile, make_job
):
    """The home's non-open tab needs every job that isn't published: closed or
    pending approval, with or without candidates in play."""
    published_empty = await _job(session, make_job, company_with_user, "pub-empty")
    pending = await _job(
        session, make_job, company_with_user, "pending", JobStatus.PENDING_APPROVAL
    )
    closed = await _job(
        session, make_job, company_with_user, "closed", JobStatus.CLOSED
    )
    closed_active = await _job(
        session, make_job, company_with_user, "closed-active", JobStatus.CLOSED
    )
    pending_tombstoned = await _job(
        session, make_job, company_with_user, "pending-gone", JobStatus.PENDING_APPROVAL
    )
    await _app(session, closed, S.WITHDRAWN)
    await _app(session, closed_active, S.APPROVED_BY_ADMIN)
    await _app(session, pending_tombstoned, S.OFFER, deleted=True)

    result = await get_job_application_counts(session)

    by_id = {i.job_id: i for i in result}
    assert set(by_id) == {
        published_empty.id,
        pending.id,
        closed.id,
        closed_active.id,
        pending_tombstoned.id,
    }
    assert by_id[pending.id].job_status == JobStatus.PENDING_APPROVAL
    assert by_id[closed.id].job_status == JobStatus.CLOSED
    # A job with nobody in play is listed with zero counts, not dropped.
    assert sum(by_id[closed.id].counts.values()) == 0
    assert sum(by_id[pending_tombstoned.id].counts.values()) == 0
    assert by_id[closed_active.id].counts[S.APPROVED_BY_ADMIN] == 1


@pytest.mark.asyncio
async def test_ordering_new_first_oldest_pending_then_title(
    session: AsyncSession, company_with_user: CompanyProfile, make_job
):
    a_none = await _job(session, make_job, company_with_user, "A-none")
    b_none = await _job(session, make_job, company_with_user, "B-none")
    z_old = await _job(session, make_job, company_with_user, "Z-old")
    m_new = await _job(session, make_job, company_with_user, "M-new")
    await _app(session, a_none, S.INTERVIEWING)
    await _app(session, z_old, S.PENDING_ADMIN_REVIEW, age_days=1)
    await _app(session, m_new, S.PENDING_ADMIN_REVIEW, age_days=5)
    await _app(session, m_new, S.PENDING_ADMIN_REVIEW, age_days=9)

    result = await get_job_application_counts(session)

    assert [i.job_id for i in result] == [
        z_old.id,
        m_new.id,
        a_none.id,
        b_none.id,
    ]


@pytest.mark.asyncio
async def test_new_candidates_oldest_first_with_content(
    session: AsyncSession, company_with_user: CompanyProfile, make_job
):
    job = await _job(session, make_job, company_with_user, "A")
    late = await _app(session, job, S.PENDING_ADMIN_REVIEW, name="late", age_days=3)
    early = await _app(session, job, S.PENDING_ADMIN_REVIEW, name="early", age_days=1)
    await _app(session, job, S.PENDING_CONTACT, name="contacted", age_days=0)

    [item] = await get_job_application_counts(session)

    assert [c.full_name for c in item.new_candidates] == ["early", "late"]
    first = item.new_candidates[0]
    assert first.application_id == early.id
    assert first.candidate_id == early.candidate_id
    assert first.applied_at == BASE + timedelta(days=1)
    assert item.new_candidates[1].application_id == late.id


@pytest.mark.asyncio
async def test_last_application_at_is_newest_in_any_status(
    session: AsyncSession, company_with_user: CompanyProfile, make_job
):
    """Withdrawn, rejected and tombstoned candidates' applications still arrived."""
    job = await _job(session, make_job, company_with_user, "A")
    await _app(session, job, S.PENDING_ADMIN_REVIEW, age_days=2)
    await _app(session, job, S.WITHDRAWN, age_days=7)
    await _app(session, job, S.REJECTED_BY_ADMIN, age_days=5)
    await _app(session, job, S.PENDING_CONTACT, age_days=9, deleted=True)

    [item] = await get_job_application_counts(session, now=BASE)

    assert item.last_application_at == BASE + timedelta(days=9)


@pytest.mark.asyncio
async def test_job_with_no_applications(
    session: AsyncSession, company_with_user: CompanyProfile, make_job
):
    """No application: no date, and staleness counts from the job's creation."""
    now = BASE + timedelta(days=200)
    young = await _job(
        session,
        make_job,
        company_with_user,
        "young",
        created_at=now - timedelta(days=STALE_JOB_AFTER_DAYS - 1),
    )
    old = await _job(
        session,
        make_job,
        company_with_user,
        "old",
        created_at=now - timedelta(days=STALE_JOB_AFTER_DAYS + 1),
    )

    by_id = {i.job_id: i for i in await get_job_application_counts(session, now=now)}

    assert by_id[young.id].last_application_at is None
    assert by_id[young.id].stale is False
    assert by_id[old.id].last_application_at is None
    assert by_id[old.id].stale is True


@pytest.mark.asyncio
async def test_stale_after_sixty_days_without_an_application(
    session: AsyncSession, company_with_user: CompanyProfile, make_job
):
    """The boundary: exactly 60 days since the newest application is not yet
    stale; a minute past it is. An old job with a recent application is fresh."""
    long_ago = BASE - timedelta(days=365)
    at_limit = await _job(
        session, make_job, company_with_user, "at", created_at=long_ago
    )
    past_limit = await _job(
        session, make_job, company_with_user, "past", created_at=long_ago
    )
    await _app(session, at_limit, S.PENDING_ADMIN_REVIEW, age_days=0)
    await _app(session, past_limit, S.PENDING_ADMIN_REVIEW, age_days=0)
    # An older application must not mask a newer one.
    await _app(session, at_limit, S.WITHDRAWN, age_days=-30)
    limit = BASE + timedelta(days=STALE_JOB_AFTER_DAYS)

    at = {i.job_id: i for i in await get_job_application_counts(session, now=limit)}
    past = {
        i.job_id: i
        for i in await get_job_application_counts(
            session, now=limit + timedelta(minutes=1)
        )
    }

    assert at[at_limit.id].stale is False
    assert past[past_limit.id].stale is True


@pytest.mark.asyncio
async def test_reopened_today_is_not_stale(
    session: AsyncSession, company_with_user: CompanyProfile, make_job
):
    """The bug published_at fixes: a job created long ago, whose last
    application is long past, was flagged the moment it was reopened."""
    now = BASE + timedelta(days=400)
    job = await _job(
        session,
        make_job,
        company_with_user,
        "reopened",
        created_at=BASE - timedelta(days=365),
        published_at=now - timedelta(hours=1),
    )
    await _app(session, job, S.WITHDRAWN, age_days=0)  # 400 days before now

    [item] = await get_job_application_counts(session, now=now)

    assert item.stale is False


@pytest.mark.asyncio
async def test_published_long_ago_without_applications_is_stale(
    session: AsyncSession, company_with_user: CompanyProfile, make_job
):
    """Counted from publishing, not creation: a day past the limit is stale, a
    day short of it is not, though both were created well before."""
    now = BASE + timedelta(days=400)
    created = now - timedelta(days=STALE_JOB_AFTER_DAYS + 100)
    stale = await _job(
        session,
        make_job,
        company_with_user,
        "stale",
        created_at=created,
        published_at=now - timedelta(days=STALE_JOB_AFTER_DAYS + 1),
    )
    fresh = await _job(
        session,
        make_job,
        company_with_user,
        "fresh",
        created_at=created,
        published_at=now - timedelta(days=STALE_JOB_AFTER_DAYS - 1),
    )

    by_id = {i.job_id: i for i in await get_job_application_counts(session, now=now)}

    assert by_id[stale.id].stale is True
    assert by_id[fresh.id].stale is False


@pytest.mark.asyncio
async def test_recent_application_beats_an_old_publish(
    session: AsyncSession, company_with_user: CompanyProfile, make_job
):
    """The later of the two counts: published long ago, applied to recently."""
    job = await _job(
        session,
        make_job,
        company_with_user,
        "busy",
        created_at=BASE - timedelta(days=365),
        published_at=BASE - timedelta(days=300),
    )
    await _app(session, job, S.PENDING_ADMIN_REVIEW, age_days=0)

    [item] = await get_job_application_counts(
        session, now=BASE + timedelta(days=STALE_JOB_AFTER_DAYS - 1)
    )

    assert item.stale is False


@pytest.mark.asyncio
async def test_only_published_jobs_go_stale(
    session: AsyncSession, company_with_user: CompanyProfile, make_job
):
    """Closing is what the marker asks for; a closed or pending job is never stale."""
    created = BASE - timedelta(days=365)
    for status in (JobStatus.CLOSED, JobStatus.PENDING_APPROVAL):
        job = await _job(
            session,
            make_job,
            company_with_user,
            status.value,
            status,
            created_at=created,
        )
        await _app(session, job, S.WITHDRAWN)

    result = await get_job_application_counts(session, now=BASE + timedelta(days=365))

    assert [i.stale for i in result] == [False, False]


@pytest.mark.asyncio
async def test_statement_count_independent_of_job_count(
    session: AsyncSession, company_with_user: CompanyProfile, make_job
):
    """N+1 guard: 1 job and 5 jobs run the same number of statements."""
    statements: list[str] = []

    def _count(conn, cursor, statement, *args):  # noqa: ARG001
        statements.append(statement)

    sync_engine = session.bind.sync_engine  # type: ignore[union-attr]

    async def measure() -> int:
        statements.clear()
        event.listen(sync_engine, "before_cursor_execute", _count)
        try:
            await get_job_application_counts(session)
        finally:
            event.remove(sync_engine, "before_cursor_execute", _count)
        return len(statements)

    first = await _job(session, make_job, company_with_user, "J0")
    await _app(session, first, S.PENDING_ADMIN_REVIEW)
    one_job = await measure()

    for i in range(1, 5):
        job = await _job(session, make_job, company_with_user, f"J{i}")
        await _app(session, job, S.PENDING_ADMIN_REVIEW)
        await _app(session, job, S.OFFER)
    five_jobs = await measure()

    assert one_job == five_jobs == 2


# ==================== naive timestamps (prod 500, 2026-12-26) ====================
# Prod's driver handed back a naive created_at / last_application_at for a
# published job; comparing it with the aware cutoff raised TypeError and the
# whole counts endpoint answered 500. A naive value is UTC.

_CUTOFF = BASE - timedelta(days=STALE_JOB_AFTER_DAYS)


def test_is_stale_with_naive_created_at_and_no_application() -> None:
    old = (_CUTOFF - timedelta(days=1)).replace(tzinfo=None)
    recent = (_CUTOFF + timedelta(days=1)).replace(tzinfo=None)
    assert _is_stale(JobStatus.PUBLISHED, None, old, _CUTOFF) is True
    assert _is_stale(JobStatus.PUBLISHED, None, recent, _CUTOFF) is False


def test_is_stale_with_naive_last_application_at() -> None:
    created = BASE - timedelta(days=365)
    old = (_CUTOFF - timedelta(days=1)).replace(tzinfo=None)
    recent = (_CUTOFF + timedelta(days=1)).replace(tzinfo=None)
    assert _is_stale(JobStatus.PUBLISHED, old, created, _CUTOFF) is True
    assert _is_stale(JobStatus.PUBLISHED, recent, created, _CUTOFF) is False


def test_naive_is_read_as_utc_not_local_time() -> None:
    """An hour either side of the cutoff decides it: a naive value must not shift."""
    just_after = (_CUTOFF + timedelta(hours=1)).replace(tzinfo=None)
    just_before = (_CUTOFF - timedelta(hours=1)).replace(tzinfo=None)
    assert _is_stale(JobStatus.PUBLISHED, None, just_after, _CUTOFF) is False
    assert _is_stale(JobStatus.PUBLISHED, None, just_before, _CUTOFF) is True


def test_is_stale_takes_the_later_of_a_naive_and_an_aware_value() -> None:
    """``max`` of a naive application and an aware publish must not raise."""
    old_naive = (_CUTOFF - timedelta(days=30)).replace(tzinfo=None)
    recent_aware = _CUTOFF + timedelta(days=1)
    assert _is_stale(JobStatus.PUBLISHED, old_naive, recent_aware, _CUTOFF) is False
    assert _is_stale(JobStatus.PUBLISHED, recent_aware, old_naive, _CUTOFF) is False
