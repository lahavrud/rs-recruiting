"""Per-job application counts for the admin home page.

Two queries regardless of the number of jobs (see ``.claude/rules/migrations.md``,
N+1 prevention): one grouped aggregate over jobs (with each job's newest
application as a correlated subquery), one for the pending candidates' names.
Both find applications through ``ix_application_job_status``. The newest-application
subquery looks a job's rows up by ``job_id`` there but reads ``created_at`` from the
table, which is fine at today's volume; an index on ``(job_id, created_at)`` would
make it index-only if that grows.
"""

from datetime import datetime, timedelta, timezone

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from rs_shared.core.utils import as_utc
from rs_shared.enums import ACTIVE_APPLICATION_STATUSES, ApplicationStatus, JobStatus
from rs_shared.models import Application, CandidateProfile, CompanyProfile, Job
from rs_shared.schemas.admin_job_counts import JobApplicationCounts, NewCandidate
from rs_shared.services.admin._filters import candidate_not_deleted

# A published job with no application for longer than this is "stale": the home
# suggests closing it. The clock starts at the later of its newest application
# and the moment it was last published (``Job.published_at``: approval, admin
# create-as-published, reopen), so a job approved late or reopened today starts
# fresh. ``created_at`` stands in only when ``published_at`` is NULL, which the
# migration's backfill and the trigger leave no published job with.
STALE_JOB_AFTER_DAYS = 60


async def get_job_application_counts(
    session: AsyncSession,
    *,
    now: datetime | None = None,
) -> list[JobApplicationCounts]:
    """Pipeline counts for every job, whatever its status.

    The home's non-open tab lists every job that is not published (closed or
    waiting for approval), with or without candidates, so none is filtered here.
    Jobs with pending candidates come first (oldest pending application first),
    then the rest by title. Tombstoned candidates are excluded from counts and
    names, matching the admin inbox queries.

    ``now`` is the clock for ``stale`` (tests pin it); defaults to the current time.
    """
    stale_before = (now or datetime.now(timezone.utc)) - timedelta(
        days=STALE_JOB_AFTER_DAYS
    )
    new_by_job = await _new_candidates_by_job(session)

    # Active applications of live candidates; the join sits inside the
    # subquery so the outer LEFT JOIN keeps jobs that have none.
    active = (
        select(Application.id, Application.job_id, Application.status)
        .join(CandidateProfile, CandidateProfile.id == Application.candidate_id)  # pyright: ignore[reportArgumentType]
        .where(
            Application.status.in_(ACTIVE_APPLICATION_STATUSES),  # pyright: ignore[reportAttributeAccessIssue]
            candidate_not_deleted(),
        )
        .subquery()
    )
    # One FILTER column per active status, built from the enum tuple so a new
    # stage needs no edit here.
    per_status = [
        func.count(active.c.id).filter(active.c.status == s).label(s.value)
        for s in ACTIVE_APPLICATION_STATUSES
    ]
    # Every application counts here, whatever its status or candidate: the
    # question is whether the job still draws applicants, not who is in play.
    last_application_at = (
        select(func.max(Application.created_at))
        .where(Application.job_id == Job.id)  # pyright: ignore[reportArgumentType]
        .correlate(Job)
        .scalar_subquery()
    )
    stmt = (
        select(
            Job.id,
            Job.title,
            Job.status,
            CompanyProfile.id,
            CompanyProfile.name,
            Job.published_at,
            Job.created_at,
            last_application_at.label("last_application_at"),
            *per_status,
            func.count(active.c.id).label("_total"),
        )
        .join(CompanyProfile, CompanyProfile.id == Job.company_id)  # pyright: ignore[reportArgumentType]
        .outerjoin(active, active.c.job_id == Job.id)  # pyright: ignore[reportArgumentType]
        .group_by(Job.id, CompanyProfile.id)  # pyright: ignore[reportArgumentType]
    )
    rows = (await session.execute(stmt)).all()

    items: list[JobApplicationCounts] = []
    for row in rows:
        (
            job_id,
            title,
            job_status,
            company_id,
            company_name,
            published_at,
            created_at,
            last_at,
            *rest,
        ) = row
        items.append(
            JobApplicationCounts(
                job_id=job_id,
                title=title,
                job_status=job_status,
                company_id=company_id,
                company_name=company_name,
                counts=dict(zip(ACTIVE_APPLICATION_STATUSES, rest[:-1], strict=True)),
                new_candidates=new_by_job.get(job_id, []),
                last_application_at=as_utc(last_at) if last_at else None,
                stale=_is_stale(
                    job_status, last_at, published_at or created_at, stale_before
                ),
            )
        )
    items.sort(key=_sort_key)
    return items


def _is_stale(
    status: JobStatus,
    last_at: datetime | None,
    live_since: datetime,
    stale_before: datetime,
) -> bool:
    """A published job with no application since ``stale_before``, counting from
    when it went live if that is later than its newest application (a job
    reopened today is fresh whatever its history). A naive timestamp is read as
    UTC."""
    if status != JobStatus.PUBLISHED:
        return False
    since = as_utc(live_since)
    if last_at is not None:
        since = max(since, as_utc(last_at))
    return since < stale_before


def _sort_key(item: JobApplicationCounts) -> tuple[int, datetime | str, str]:
    if item.new_candidates:
        return (0, item.new_candidates[0].applied_at, item.title)
    return (1, "", item.title)


async def _new_candidates_by_job(
    session: AsyncSession,
) -> dict[int, list[NewCandidate]]:
    stmt = (
        select(
            Application.id,
            Application.job_id,
            Application.candidate_id,
            CandidateProfile.full_name,
            Application.created_at,
        )
        .join(CandidateProfile, CandidateProfile.id == Application.candidate_id)  # pyright: ignore[reportArgumentType]
        .where(
            Application.status == ApplicationStatus.PENDING_ADMIN_REVIEW,
            candidate_not_deleted(),
        )
        .order_by(Application.created_at, Application.id)  # pyright: ignore[reportArgumentType]
    )
    grouped: dict[int, list[NewCandidate]] = {}
    for app_id, job_id, cand_id, full_name, created_at in (
        await session.execute(stmt)
    ).all():
        grouped.setdefault(job_id, []).append(
            NewCandidate(
                application_id=app_id,
                candidate_id=cand_id,
                full_name=full_name,
                applied_at=as_utc(created_at),
            )
        )
    return grouped
