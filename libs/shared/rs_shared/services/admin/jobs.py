"""Admin service layer for direct job CRUD.

Separate from `jobs_admin.py` (approval workflow) — these functions let
an admin manage any job in any status, including creating jobs directly
on behalf of a company that hasn't been onboarded yet.
"""

from datetime import datetime, timezone

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from rs_shared.core.infrastructure.database_helpers import get_by_id_or_raise
from rs_shared.enums import JobStatus
from rs_shared.models import Application, CompanyProfile, Job
from rs_shared.schemas import (
    JobAdminCreate,
    JobAdminDetail,
    JobAdminUpdate,
    JobCompanyContact,
    JobRead,
)
from rs_shared.services.admin._job_close import close_active_applications
from rs_shared.services.admin._job_republish import (
    status_move_detail,
    was_live_when_closed,
)
from rs_shared.services.exceptions import CompanyNotFoundError, JobNotFoundError
from rs_shared.services.utils.application_audit import audit_application_deletes
from rs_shared.services.utils.audit import (
    changed_fields,
    fields_detail,
    record_audit_event,
)


async def get_admin_job(job_id: int, session: AsyncSession) -> JobAdminDetail:
    """One job for the admin's job page, with whether its company has an account,
    its contact person and, for a closed job, when it closed and whether it may
    be republished. Three constant selects (the job, then its company and the
    company's user through ``selectinload``), and for a closed job up to two
    more (its audit trail, one application)."""
    job = (
        await session.execute(
            select(Job)
            .options(selectinload(Job.company).selectinload(CompanyProfile.user))
            .where(Job.id == job_id)  # pyright: ignore[reportArgumentType]
        )
    ).scalar_one_or_none()
    if job is None:
        raise JobNotFoundError(f"Job with ID {job_id} not found")
    company = job.company
    name = f"{company.contact_first_name} {company.contact_last_name}".strip()
    phone = company.contact_mobile_phone or company.contact_landline_phone
    return JobAdminDetail(
        **JobRead.model_validate(job).model_dump(),
        company_has_account=company.user is not None,
        closed_at=job.closed_at,
        can_republish=job.status == JobStatus.CLOSED
        and await was_live_when_closed(job_id, session),
        company_contact=JobCompanyContact(
            name=name,
            email=company.contact_email or None,
            phone=phone or None,
        ),
    )


async def admin_create_job(
    data: JobAdminCreate, session: AsyncSession, *, actor_user_id: int | None = None
) -> JobRead:
    """Create a job directly under an existing company profile.

    Raises:
        CompanyNotFoundError: If the referenced `company_id` does not exist.
    """
    await get_by_id_or_raise(
        session,
        CompanyProfile,
        data.company_id,
        lambda pk: CompanyNotFoundError(f"Company profile {pk} not found"),
    )

    job = Job(
        company_id=data.company_id,
        title=data.title,
        short_description=data.short_description,
        description=data.description,
        requirements=[r.model_dump() for r in data.requirements],
        tags=list(data.tags),
        is_featured=data.is_featured,
        location=data.location,
        salary_min=data.salary_min,
        salary_max=data.salary_max,
        status=data.status,
    )
    session.add(job)
    await session.flush()
    # The status shows when a job went live without the approval step.
    await record_audit_event(
        session,
        actor_user_id=actor_user_id,
        action="job.create",
        target_type="job",
        target_id=job.id,  # pyright: ignore[reportArgumentType]
        detail=f"source=admin,status={job.status.value}",
    )

    await session.refresh(job, attribute_names=["company"])
    return JobRead.model_validate(job)


async def update_job(
    job_id: int,
    data: JobAdminUpdate,
    session: AsyncSession,
    *,
    actor_user_id: int | None = None,
) -> JobRead:
    """Apply a partial update to a job. Admin can edit any field at any status.

    Sends the company no email, whatever changes (closing included): the admin
    acts as the company side for now. Closing does notify the candidates, via
    ``close_active_applications``.

    Raises:
        JobNotFoundError: If no job with that id exists.
    """
    result = await session.execute(
        select(Job).options(selectinload(Job.company)).where(Job.id == job_id)  # pyright: ignore[reportArgumentType]
    )
    job = result.scalar_one_or_none()
    if job is None:
        raise JobNotFoundError(f"Job {job_id} not found")

    # model_dump serializes nested pydantic items (e.g. JobRequirementItem)
    # to plain dicts, which is exactly what the JSONB column wants.
    payload = data.model_dump(exclude_unset=True)

    changed = changed_fields(job, payload)
    old_status = job.status

    for field, value in payload.items():
        setattr(job, field, value)
    job.updated_at = datetime.now(timezone.utc)
    # closed_at and published_at are not set here on purpose: their triggers
    # (job_closed_at_stamp, job_published_at_stamp) maintain them for every
    # writer, ORM or not, so a reopen restarts published_at. See models/jobs.py.

    # Any entry into CLOSED sweeps, not just PUBLISHED → CLOSED. Gating on
    # PUBLISHED assumed only a published job can hold active applications, which
    # a PUBLISHED → PENDING_APPROVAL → CLOSED path breaks: the applications
    # survive the first hop, then the close skips them with no second chance
    # (re-closing an already-CLOSED job is a no-op). Re-closing stays a no-op
    # because old_status is then CLOSED; a job with nothing active to sweep
    # costs one empty SELECT.
    is_closing = old_status != JobStatus.CLOSED and job.status == JobStatus.CLOSED

    await session.flush()

    if changed:
        await record_audit_event(
            session,
            actor_user_id=actor_user_id,
            action="job.update",
            target_type="job",
            target_id=job_id,
            detail=fields_detail(changed)
            + (
                f";{status_move_detail(old_status, job.status)}"
                if job.status != old_status
                else ""
            ),
        )

    # When a published job is closed, notify all active applicants and
    # transition their applications to JOB_CLOSED.
    if is_closing:
        await close_active_applications(
            job_id, job.title, session, actor_user_id=actor_user_id
        )

    await session.refresh(job, attribute_names=["company"])
    return JobRead.model_validate(job)


async def delete_job(
    job_id: int, session: AsyncSession, *, actor_user_id: int | None = None
) -> None:
    """Hard-delete a job and cascade through its applications.

    Candidate profiles and resume files are preserved — they belong to the
    candidate, not the job.

    Raises:
        JobNotFoundError: If no job with that id exists.
    """
    job = await get_by_id_or_raise(
        session, Job, job_id, lambda pk: JobNotFoundError(f"Job {pk} not found")
    )

    title = job.title
    await audit_application_deletes(
        session,
        Application.job_id == job_id,  # pyright: ignore[reportArgumentType]
        actor_user_id=actor_user_id,
        cause="job_delete",
    )
    await session.execute(
        delete(Application).where(Application.job_id == job_id)  # pyright: ignore[reportArgumentType]
    )
    await session.delete(job)
    await session.flush()
    await record_audit_event(
        session,
        actor_user_id=actor_user_id,
        action="job.delete",
        target_type="job",
        target_id=job_id,
        detail=f"title={title}",
    )
