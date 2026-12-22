"""Per-job application counts for the admin home page.

Two queries regardless of the number of jobs (see ``.claude/rules/migrations.md``,
N+1 prevention): one grouped aggregate over jobs, one for the pending
candidates' names. Both ride ``ix_application_job_status``.
"""

from datetime import datetime

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from rs_shared.enums import ACTIVE_APPLICATION_STATUSES, ApplicationStatus, JobStatus
from rs_shared.models import Application, CandidateProfile, CompanyProfile, Job
from rs_shared.schemas.admin_job_counts import JobApplicationCounts, NewCandidate
from rs_shared.services.admin._filters import candidate_not_deleted


async def get_job_application_counts(
    session: AsyncSession,
) -> list[JobApplicationCounts]:
    """Pipeline counts for every published job and every job still in play.

    Jobs with pending candidates come first (oldest pending application first),
    then the rest by title. Tombstoned candidates are excluded from counts and
    names, matching the admin inbox queries.
    """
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
    stmt = (
        select(
            Job.id,
            Job.title,
            Job.status,
            CompanyProfile.name,
            *per_status,
            func.count(active.c.id).label("_total"),
        )
        .join(CompanyProfile, CompanyProfile.id == Job.company_id)  # pyright: ignore[reportArgumentType]
        .outerjoin(active, active.c.job_id == Job.id)  # pyright: ignore[reportArgumentType]
        .group_by(Job.id, CompanyProfile.id)  # pyright: ignore[reportArgumentType]
        .having(
            (Job.status == JobStatus.PUBLISHED) | (func.count(active.c.id) > 0)  # pyright: ignore[reportArgumentType]
        )
    )
    rows = (await session.execute(stmt)).all()

    items: list[JobApplicationCounts] = []
    for row in rows:
        job_id, title, job_status, company_name, *rest = row
        items.append(
            JobApplicationCounts(
                job_id=job_id,
                title=title,
                job_status=job_status,
                company_name=company_name,
                counts=dict(zip(ACTIVE_APPLICATION_STATUSES, rest[:-1], strict=True)),
                new_candidates=new_by_job.get(job_id, []),
            )
        )
    items.sort(key=_sort_key)
    return items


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
                applied_at=created_at,
            )
        )
    return grouped
