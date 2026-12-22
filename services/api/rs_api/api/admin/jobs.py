"""Admin endpoints for job management — CRUD and approval workflow."""

from typing import Literal

from fastapi import APIRouter, Depends, Query, Request, status
from sqlalchemy.ext.asyncio import AsyncSession

from rs_api.infrastructure.dependencies import get_current_admin
from rs_api.infrastructure.error_handling import service_exception_to_http
from rs_api.infrastructure.limiter import get_limiter
from rs_shared.core.infrastructure.database import get_session
from rs_shared.core.infrastructure.pagination import (
    DEFAULT_LIMIT,
    MAX_LIMIT,
    CursorPage,
)
from rs_shared.core.infrastructure.transactions import transactional
from rs_shared.enums import JobStatus
from rs_shared.models import User
from rs_shared.schemas import (
    JobAdminCreate,
    JobAdminDetail,
    JobAdminUpdate,
    JobCandidateMatchRead,
    JobContactEmailRequest,
    JobRead,
)
from rs_shared.services.admin.jobs import (
    JobSortColumn,
    admin_create_job,
    delete_job,
    get_admin_job,
    list_jobs,
    update_job,
)
from rs_shared.services.admin.jobs_workflow import (
    approve_job,
    contact_job,
    list_pending_jobs,
    reject_job,
)
from rs_shared.services.admin.matches import get_job_candidate_matches
from rs_shared.services.exceptions import (
    CompanyHasNoAccountError,
    CompanyNotFoundError,
    InvalidCursorError,
    JobNotFoundError,
    JobNotPendingError,
)

router = APIRouter(prefix="/api/admin", tags=["admin"])
limiter = get_limiter()


@router.get("/jobs/pending", response_model=CursorPage[JobRead])
async def get_pending_jobs(
    cursor: str | None = None,
    limit: int = DEFAULT_LIMIT,
    current_admin: User = Depends(get_current_admin),
    session: AsyncSession = Depends(get_session),
) -> CursorPage[JobRead]:
    """List PENDING_APPROVAL job postings, cursor-paginated."""
    return await list_pending_jobs(session, cursor=cursor, limit=limit)


@router.get("/jobs", response_model=CursorPage[JobRead])
async def get_jobs(
    status: JobStatus | None = None,
    company_id: int | None = None,
    q: str | None = Query(default=None, max_length=255),
    cursor: str | None = None,
    limit: int = Query(default=DEFAULT_LIMIT, ge=1, le=MAX_LIMIT),
    sort: JobSortColumn = Query(default="created_at"),
    order: Literal["asc", "desc"] = Query(default="desc"),
    sort2: JobSortColumn | None = Query(default=None),
    order2: Literal["asc", "desc"] = Query(default="desc"),
    current_admin: User = Depends(get_current_admin),
    session: AsyncSession = Depends(get_session),
) -> CursorPage[JobRead]:
    """List jobs across all statuses, sorted by `sort`/`order`, cursor-paginated.

    `sort2`/`order2` add a second sort column as a tiebreaker — e.g.
    `sort=status&sort2=created_at` groups by status, then by date within each group.
    """
    try:
        return await list_jobs(
            session,
            status=status,
            company_id=company_id,
            q=q,
            cursor=cursor,
            limit=limit,
            sort=sort,
            order=order,
            sort2=sort2,
            order2=order2,
        )
    except InvalidCursorError as exc:
        raise service_exception_to_http(exc) from exc


@router.post("/jobs", response_model=JobRead, status_code=status.HTTP_201_CREATED)
async def create_job(
    data: JobAdminCreate,
    current_admin: User = Depends(get_current_admin),
    session: AsyncSession = Depends(get_session),
) -> JobRead:
    """Create a job directly under an existing company profile.

    Status defaults to PUBLISHED — admin-created jobs skip the approval flow.
    """
    try:
        async with transactional(session):
            return await admin_create_job(data, session, actor_user_id=current_admin.id)
    except CompanyNotFoundError as e:
        raise service_exception_to_http(e) from e


@router.get("/jobs/{job_id}", response_model=JobAdminDetail)
async def get_job_endpoint(
    job_id: int,
    current_admin: User = Depends(get_current_admin),
    session: AsyncSession = Depends(get_session),
) -> JobAdminDetail:
    """Fetch a job by id (any status), with its company's account flag and contact."""
    try:
        return await get_admin_job(job_id, session)
    except JobNotFoundError as e:
        raise service_exception_to_http(e) from e


@router.get(
    "/jobs/{job_id}/candidate-matches",
    response_model=list[JobCandidateMatchRead],
)
async def get_job_candidate_matches_endpoint(
    job_id: int,
    current_admin: User = Depends(get_current_admin),
    session: AsyncSession = Depends(get_session),
) -> list[JobCandidateMatchRead]:
    """Ranked resume-match results for a job, best score first."""
    try:
        return await get_job_candidate_matches(job_id, session)
    except JobNotFoundError as e:
        raise service_exception_to_http(e) from e


@router.put("/jobs/{job_id}", response_model=JobRead)
async def update_job_endpoint(
    job_id: int,
    data: JobAdminUpdate,
    current_admin: User = Depends(get_current_admin),
    session: AsyncSession = Depends(get_session),
) -> JobRead:
    """Partially update any field on a job at any status."""
    try:
        async with transactional(session):
            return await update_job(
                job_id, data, session, actor_user_id=current_admin.id
            )
    except JobNotFoundError as e:
        raise service_exception_to_http(e) from e


@router.delete("/jobs/{job_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_job_endpoint(
    job_id: int,
    current_admin: User = Depends(get_current_admin),
    session: AsyncSession = Depends(get_session),
) -> None:
    """Hard-delete a job and cascade through its applications."""
    try:
        async with transactional(session):
            await delete_job(job_id, session, actor_user_id=current_admin.id)
    except JobNotFoundError as e:
        raise service_exception_to_http(e) from e


@router.post(
    "/jobs/{job_id}/approve", response_model=JobRead, status_code=status.HTTP_200_OK
)
async def approve_job_posting(
    job_id: int,
    current_admin: User = Depends(get_current_admin),
    session: AsyncSession = Depends(get_session),
) -> JobRead:
    """Approve a pending job; sets status to PUBLISHED and notifies the company."""
    try:
        async with transactional(session):
            return await approve_job(job_id, session, actor_user_id=current_admin.id)
    except (JobNotFoundError, JobNotPendingError) as e:
        raise service_exception_to_http(e) from e


@router.post("/jobs/{job_id}/reject", status_code=status.HTTP_204_NO_CONTENT)
async def reject_job_posting(
    job_id: int,
    current_admin: User = Depends(get_current_admin),
    session: AsyncSession = Depends(get_session),
) -> None:
    """Reject a pending job; sets status to CLOSED and notifies the company."""
    try:
        async with transactional(session):
            await reject_job(job_id, session, actor_user_id=current_admin.id)
    except (JobNotFoundError, JobNotPendingError) as e:
        raise service_exception_to_http(e) from e


@router.post("/jobs/{job_id}/contact", status_code=status.HTTP_204_NO_CONTENT)
@limiter.limit("20/hour")
async def contact_job_posting(
    request: Request,
    job_id: int,
    body: JobContactEmailRequest,
    current_admin: User = Depends(get_current_admin),
    session: AsyncSession = Depends(get_session),
) -> None:
    """Email the job's company. 409 ``company_has_no_account``: nothing was sent."""
    try:
        # Queueing the email writes an outbox row, so this endpoint now needs a
        # transaction like the rest — it had none while the send was fire-and-forget.
        async with transactional(session):
            await contact_job(job_id, body.admin_note, session)
    except (JobNotFoundError, CompanyHasNoAccountError) as e:
        raise service_exception_to_http(e) from e
