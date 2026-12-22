"""Unit tests for job service layer."""

from unittest.mock import AsyncMock, patch

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from rs_shared.core.infrastructure.transactions import transactional
from rs_shared.enums import ApplicationStatus, JobStatus, UserRole
from rs_shared.models import Application, CandidateProfile, CompanyProfile, Job, User
from rs_shared.schemas import JobCreate, JobUpdate
from rs_shared.services.company.jobs import (
    create_job,
    delete_job,
    get_job,
    list_company_jobs,
    list_job_applications,
    update_application_status,
    update_job,
)
from rs_shared.services.exceptions import (
    ApplicationNotFoundError,
    CompanyNotFoundError,
    InvalidApplicationStatusTransitionError,
    JobCannotBeDeletedError,
    JobCannotBeUpdatedError,
    JobNotFoundError,
    JobNotOwnedByCompanyError,
)


@pytest.fixture
async def admin_user(session: AsyncSession) -> User:
    """Create an admin user for testing."""
    user = User(
        email="admin@test.com",
        hashed_password="hashed",
        role=UserRole.ADMIN,
        is_active=True,
    )
    session.add(user)
    await session.commit()
    await session.refresh(user)
    return user


@pytest.fixture
async def job(session: AsyncSession, company_with_user: CompanyProfile) -> Job:
    """Create a job for testing."""
    assert company_with_user.id is not None
    job = Job(
        company_id=company_with_user.id,
        title="Senior Python Developer",
        short_description="Short blurb for testing.",
        description="We are looking for a senior Python developer...",
        requirements=[
            {"text": "5+ years experience with Python, FastAPI, PostgreSQL"},
            {"text": "Req 2"},
            {"text": "Req 3"},
        ],
        location="Tel Aviv, Israel",
        status=JobStatus.PENDING_APPROVAL,
        salary_min=15000,
        salary_max=25000,
    )
    session.add(job)
    await session.commit()
    await session.refresh(job)
    assert job.id is not None
    return job


@pytest.mark.asyncio
@patch("rs_shared.services.company.jobs.queue_email")
@patch("rs_shared.services.company.jobs.get_all_admin_emails")
async def test_create_job_success(
    mock_get_admin_emails: AsyncMock,
    mock_enqueue_email: AsyncMock,
    session: AsyncSession,
    company_with_user: CompanyProfile,
):
    """Test creating a job successfully."""
    mock_enqueue_email.return_value = "test-job-id"
    mock_get_admin_emails.return_value = ["admin@test.com"]
    assert company_with_user.id is not None

    job_data = JobCreate(
        title="Senior Python Developer",
        short_description="Short blurb for testing.",
        description="We are looking for a senior Python developer...",
        requirements=[
            {"text": "5+ years experience with Python, FastAPI, PostgreSQL"},
            {"text": "Req 2"},
            {"text": "Req 3"},
        ],
        location="Tel Aviv, Israel",
        salary_min=20000,
        salary_max=30000,
    )

    async with transactional(session):
        result = await create_job(job_data, company_with_user.id, session)

    assert result.id is not None
    assert result.title == "Senior Python Developer"
    assert result.status == JobStatus.PENDING_APPROVAL
    assert result.company_id == company_with_user.id

    # Verify job was saved to database
    db_job = await session.get(Job, result.id)
    assert db_job is not None
    assert db_job.title == "Senior Python Developer"

    # Verify email was sent to admins (fires via defer_after_commit after commit)
    mock_enqueue_email.assert_called_once()
    # The link opens the new job itself, not the old jobs list.
    html = mock_enqueue_email.call_args.kwargs["html_body"]
    assert f'/login?redirect=%2Fadmin%2Fjobs%2F{result.id}"' in html


@pytest.mark.asyncio
async def test_create_job_company_not_found(session: AsyncSession):
    """Test creating a job with non-existent company."""
    job_data = JobCreate(
        title="Senior Python Developer",
        short_description="Short blurb for testing.",
        description="Description",
        requirements=[{"text": "Requirements"}, {"text": "Req 2"}, {"text": "Req 3"}],
        location="Location",
        salary_min=10000,
        salary_max=15000,
    )

    with pytest.raises(CompanyNotFoundError, match="Company with ID 999 not found"):
        await create_job(job_data, 999, session)


@pytest.mark.asyncio
async def test_get_job_success(session: AsyncSession, pending_job: Job):
    """Test getting a job by ID."""
    assert pending_job.id is not None
    result = await get_job(pending_job.id, session)

    assert result.id == pending_job.id
    assert result.title == pending_job.title
    assert result.status == pending_job.status


@pytest.mark.asyncio
async def test_get_job_not_found(session: AsyncSession):
    """Test getting a non-existent job."""
    with pytest.raises(JobNotFoundError, match="Job with ID 999 not found"):
        await get_job(999, session)


@pytest.mark.asyncio
async def test_list_company_jobs(
    session: AsyncSession, company_with_user: CompanyProfile
):
    """Test listing jobs for a company."""
    assert company_with_user.id is not None
    # Create multiple jobs
    job1 = Job(
        company_id=company_with_user.id,
        title="Job 1",
        short_description="Short blurb for testing.",
        description="Description 1",
        requirements=[{"text": "Requirements 1"}, {"text": "Req 2"}, {"text": "Req 3"}],
        location="Location 1",
        salary_min=15000,
        salary_max=25000,
    )
    job2 = Job(
        company_id=company_with_user.id,
        title="Job 2",
        short_description="Short blurb for testing.",
        description="Description 2",
        requirements=[{"text": "Requirements 2"}, {"text": "Req 2"}, {"text": "Req 3"}],
        location="Location 2",
        salary_min=15000,
        salary_max=25000,
    )
    session.add(job1)
    session.add(job2)
    await session.commit()

    page = await list_company_jobs(company_with_user.id, session)

    assert len(page.items) == 2
    assert page.items[0].title in ["Job 1", "Job 2"]
    assert page.items[1].title in ["Job 1", "Job 2"]


@pytest.mark.asyncio
@patch("rs_shared.services.company.jobs.queue_email")
@patch("rs_shared.services.company.jobs.get_all_admin_emails")
async def test_update_job_success(
    mock_get_admin_emails: AsyncMock,
    mock_enqueue_email: AsyncMock,
    session: AsyncSession,
    job: Job,
    company_with_user: CompanyProfile,
):
    """Test updating a job successfully."""
    mock_enqueue_email.return_value = "test-job-id"
    mock_get_admin_emails.return_value = ["admin@test.com"]
    assert job.id is not None
    assert company_with_user.id is not None

    job_data = JobUpdate(title="Updated Title", location="Updated Location")

    async with transactional(session):
        result = await update_job(job.id, job_data, company_with_user.id, session)

    assert result.title == "Updated Title"
    assert result.location == "Updated Location"
    assert result.description == job.description  # Unchanged

    # Verify job was updated in database
    db_job = await session.get(Job, job.id)
    assert db_job is not None
    assert db_job.title == "Updated Title"
    assert db_job.location == "Updated Location"

    # Verify email was sent to admins (fires via defer_after_commit after commit)
    mock_enqueue_email.assert_called_once()
    html = mock_enqueue_email.call_args.kwargs["html_body"]
    assert f'/login?redirect=%2Fadmin%2Fjobs%2F{job.id}"' in html


@pytest.mark.asyncio
async def test_update_job_not_found(
    session: AsyncSession, company_with_user: CompanyProfile
):
    """Test updating a non-existent job."""
    assert company_with_user.id is not None
    job_data = JobUpdate(title="Updated Title")

    with pytest.raises(JobNotFoundError, match="Job with ID 999 not found"):
        await update_job(999, job_data, company_with_user.id, session)


@pytest.mark.asyncio
async def test_update_job_not_owned(
    session: AsyncSession,
    job: Job,
    company_with_user: CompanyProfile,
):
    """Test updating a job not owned by the company."""
    assert job.id is not None
    # Create another company
    other_user = User(
        email="other@test.com",
        hashed_password="hashed",
        role=UserRole.COMPANY,
        is_active=True,
    )
    session.add(other_user)
    await session.flush()
    assert other_user.id is not None

    other_company = CompanyProfile(
        user_id=other_user.id,
        name="Other Company",
        company_id="123456789",
        address="רח׳ הדוגמה 1, תל אביב",
        contact_email=other_user.email,
        contact_first_name="ישראל",
        contact_last_name="ישראלי",
        contact_mobile_phone="0501234567",
    )
    session.add(other_company)
    await session.commit()
    await session.refresh(other_company)
    assert other_company.id is not None

    job_data = JobUpdate(title="Updated Title")

    with pytest.raises(
        JobNotOwnedByCompanyError,
        match=f"Job {job.id} is not owned by company {other_company.id}",
    ):
        await update_job(job.id, job_data, other_company.id, session)


@pytest.mark.asyncio
async def test_update_job_cannot_be_updated_closed(
    session: AsyncSession,
    job: Job,
    company_with_user: CompanyProfile,
):
    """Test updating a job with CLOSED status."""
    assert job.id is not None
    assert company_with_user.id is not None
    # Set job status to CLOSED
    job.status = JobStatus.CLOSED
    await session.commit()

    job_data = JobUpdate(title="Updated Title")

    with pytest.raises(
        JobCannotBeUpdatedError,
        match=f"Job {job.id} with status JobStatus.CLOSED cannot be updated",
    ):
        await update_job(job.id, job_data, company_with_user.id, session)


@pytest.mark.asyncio
async def test_update_job_cannot_change_status(
    session: AsyncSession,
    job: Job,
    company_with_user: CompanyProfile,
):
    """Test that companies cannot change job status."""
    assert job.id is not None
    assert company_with_user.id is not None
    job_data = JobUpdate(status=JobStatus.PUBLISHED)

    with pytest.raises(
        JobCannotBeUpdatedError,
        match="Companies cannot change job status",
    ):
        await update_job(job.id, job_data, company_with_user.id, session)


@pytest.mark.asyncio
async def test_delete_job_success(
    session: AsyncSession,
    job: Job,
    company_with_user: CompanyProfile,
):
    """Test deleting a job successfully."""
    assert job.id is not None
    assert company_with_user.id is not None
    job_id = job.id
    await delete_job(job_id, company_with_user.id, session)
    await session.commit()

    # Verify job was deleted
    db_job = await session.get(Job, job_id)
    assert db_job is None


@pytest.mark.asyncio
async def test_delete_job_not_found(
    session: AsyncSession, company_with_user: CompanyProfile
):
    """Test deleting a non-existent job."""
    assert company_with_user.id is not None
    with pytest.raises(JobNotFoundError, match="Job with ID 999 not found"):
        await delete_job(999, company_with_user.id, session)


@pytest.mark.asyncio
async def test_delete_job_not_owned(
    session: AsyncSession,
    job: Job,
    company_with_user: CompanyProfile,
):
    """Test deleting a job not owned by the company."""
    assert job.id is not None
    # Create another company
    other_user = User(
        email="other@test.com",
        hashed_password="hashed",
        role=UserRole.COMPANY,
        is_active=True,
    )
    session.add(other_user)
    await session.flush()
    assert other_user.id is not None

    other_company = CompanyProfile(
        user_id=other_user.id,
        name="Other Company",
        company_id="123456789",
        address="רח׳ הדוגמה 1, תל אביב",
        contact_email=other_user.email,
        contact_first_name="ישראל",
        contact_last_name="ישראלי",
        contact_mobile_phone="0501234567",
    )
    session.add(other_company)
    await session.commit()
    await session.refresh(other_company)
    assert other_company.id is not None

    with pytest.raises(
        JobNotOwnedByCompanyError,
        match=f"Job {job.id} is not owned by company {other_company.id}",
    ):
        await delete_job(job.id, other_company.id, session)


@pytest.mark.asyncio
async def test_delete_job_cannot_be_deleted_published(
    session: AsyncSession,
    job: Job,
    company_with_user: CompanyProfile,
):
    """Test deleting a job with PUBLISHED status."""
    assert job.id is not None
    assert company_with_user.id is not None
    # Set job status to PUBLISHED
    job.status = JobStatus.PUBLISHED
    await session.commit()

    with pytest.raises(
        JobCannotBeDeletedError,
        match="cannot be deleted. Only jobs with PENDING_APPROVAL status",
    ):
        await delete_job(job.id, company_with_user.id, session)


@pytest.mark.asyncio
async def test_delete_job_cannot_be_deleted_closed(
    session: AsyncSession,
    job: Job,
    company_with_user: CompanyProfile,
):
    """Test deleting a job with CLOSED status."""
    assert job.id is not None
    assert company_with_user.id is not None
    # Set job status to CLOSED
    job.status = JobStatus.CLOSED
    await session.commit()

    with pytest.raises(
        JobCannotBeDeletedError,
        match="cannot be deleted. Only jobs with PENDING_APPROVAL status",
    ):
        await delete_job(job.id, company_with_user.id, session)


# ==================== company application-status transitions ====================


async def _make_approved_application(session: AsyncSession, job: Job) -> Application:
    """A candidate + APPROVED_BY_ADMIN application (i.e. pushed to the employer)."""
    candidate = CandidateProfile(
        full_name="Dana Applicant",
        email="dana@applicant.com",
        phone="0501234567",
    )
    session.add(candidate)
    await session.flush()
    app = Application(
        job_id=job.id,
        candidate_id=candidate.id,
        status=ApplicationStatus.APPROVED_BY_ADMIN,
    )
    session.add(app)
    await session.commit()
    await session.refresh(app)
    return app


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "target",
    [
        ApplicationStatus.INTERVIEWING,
        ApplicationStatus.OFFER,
        ApplicationStatus.HIRED,
        ApplicationStatus.REJECTED_BY_COMPANY,
    ],
)
async def test_company_can_set_pipeline_status(
    session: AsyncSession, job: Job, company_with_user: CompanyProfile, target
):
    """Employers may advance/decide across their own pipeline statuses."""
    assert company_with_user.id is not None
    app = await _make_approved_application(session, job)

    result = await update_application_status(
        job.id, app.id, target.value, company_with_user.id, session
    )

    assert result.status == target.value


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "target",
    [
        ApplicationStatus.APPROVED_BY_ADMIN,
        ApplicationStatus.REJECTED_BY_ADMIN,
        ApplicationStatus.PENDING_ADMIN_REVIEW,
        ApplicationStatus.PENDING_CONTACT,
        ApplicationStatus.IN_ADMIN_REVIEW,
        ApplicationStatus.JOB_CLOSED,
    ],
)
async def test_company_cannot_set_non_settable_status(
    session: AsyncSession, job: Job, company_with_user: CompanyProfile, target
):
    """Admin-owned / intake statuses are not employer-settable."""
    assert company_with_user.id is not None
    app = await _make_approved_application(session, job)

    with pytest.raises(InvalidApplicationStatusTransitionError):
        await update_application_status(
            job.id, app.id, target.value, company_with_user.id, session
        )


@pytest.mark.asyncio
async def test_company_rejects_unknown_status(
    session: AsyncSession, job: Job, company_with_user: CompanyProfile
):
    """A garbage status string is rejected, not coerced."""
    assert company_with_user.id is not None
    app = await _make_approved_application(session, job)

    with pytest.raises(InvalidApplicationStatusTransitionError):
        await update_application_status(
            job.id, app.id, "NONSENSE", company_with_user.id, session
        )


# ── Audit trail for company actions ───────────────────────────────────────────


async def _audit_rows(session: AsyncSession, action: str) -> list:
    from sqlalchemy import select

    from rs_shared.models import AuditLog

    result = await session.execute(
        select(AuditLog).where(AuditLog.action == action)  # pyright: ignore[reportArgumentType]
    )
    return list(result.scalars().all())


@pytest.mark.asyncio
async def test_company_status_change_is_audited(
    session: AsyncSession, job: Job, company_with_user: CompanyProfile
):
    """Regression: a company could move a candidate to HIRED with no audit row,
    so neither the admin nor the activity panes ever saw it."""
    assert company_with_user.id is not None
    app = await _make_approved_application(session, job)

    await update_application_status(
        job.id,
        app.id,
        ApplicationStatus.HIRED.value,
        company_with_user.id,
        session,
        actor_user_id=company_with_user.user_id,
        ip_address="203.0.113.7",
    )

    [row] = await _audit_rows(session, "application.status_change")
    assert row.target_type == "Application"
    assert row.target_id == app.id
    assert row.detail == "APPROVED_BY_ADMIN->HIRED"
    assert row.actor_user_id == company_with_user.user_id
    assert row.ip_address == "203.0.113.7"


@pytest.mark.asyncio
async def test_company_status_noop_is_not_audited(
    session: AsyncSession, job: Job, company_with_user: CompanyProfile
):
    """Same as the admin path: re-saving the current status records nothing."""
    assert company_with_user.id is not None
    app = await _make_approved_application(session, job)
    app.status = ApplicationStatus.INTERVIEWING
    await session.flush()

    await update_application_status(
        job.id,
        app.id,
        ApplicationStatus.INTERVIEWING.value,
        company_with_user.id,
        session,
        actor_user_id=company_with_user.user_id,
    )

    assert await _audit_rows(session, "application.status_change") == []


@pytest.mark.asyncio
@patch("rs_shared.services.company.jobs.queue_email")
async def test_create_job_is_audited(
    mock_enqueue_email: AsyncMock,
    session: AsyncSession,
    company_with_user: CompanyProfile,
):
    assert company_with_user.id is not None
    job_data = JobCreate(
        title="Audited Role",
        short_description="Short.",
        description="Long description.",
        requirements=[{"text": "Req 1"}, {"text": "Req 2"}, {"text": "Req 3"}],
        location="Tel Aviv",
        salary_min=1,
        salary_max=2,
    )

    async with transactional(session):
        created = await create_job(
            job_data,
            company_with_user.id,
            session,
            actor_user_id=company_with_user.user_id,
        )

    [row] = await _audit_rows(session, "job.create")
    assert (row.target_type, row.target_id) == ("job", created.id)
    assert row.actor_user_id == company_with_user.user_id


@pytest.mark.asyncio
@patch("rs_shared.services.company.jobs.queue_email")
@patch("rs_shared.services.company.jobs.get_all_admin_emails")
async def test_update_job_audits_changed_field_names_only(
    mock_get_admin_emails: AsyncMock,
    mock_enqueue_email: AsyncMock,
    session: AsyncSession,
    job: Job,
    company_with_user: CompanyProfile,
):
    """Field names, never values; unchanged fields are left out."""
    mock_get_admin_emails.return_value = []
    assert job.id is not None and company_with_user.id is not None

    async with transactional(session):
        await update_job(
            job.id,
            JobUpdate(title="Brand New Title", location=job.location),
            company_with_user.id,
            session,
            actor_user_id=company_with_user.user_id,
        )

    [row] = await _audit_rows(session, "job.update")
    assert (row.target_type, row.target_id) == ("job", job.id)
    assert row.detail == "fields=title"
    assert "Brand New Title" not in (row.detail or "")


@pytest.mark.asyncio
async def test_delete_job_is_audited(
    session: AsyncSession, job: Job, company_with_user: CompanyProfile
):
    assert job.id is not None and company_with_user.id is not None
    job_id = job.id

    async with transactional(session):
        await delete_job(
            job_id,
            company_with_user.id,
            session,
            actor_user_id=company_with_user.user_id,
        )

    [row] = await _audit_rows(session, "job.delete")
    assert (row.target_type, row.target_id) == ("job", job_id)


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "hidden_status",
    [
        ApplicationStatus.PENDING_ADMIN_REVIEW,
        ApplicationStatus.PENDING_CONTACT,
        ApplicationStatus.IN_ADMIN_REVIEW,
        ApplicationStatus.REJECTED_BY_ADMIN,
        ApplicationStatus.WITHDRAWN,
        ApplicationStatus.JOB_CLOSED,
    ],
)
async def test_company_cannot_move_an_application_it_cannot_see(
    session: AsyncSession,
    job: Job,
    company_with_user: CompanyProfile,
    hidden_status: ApplicationStatus,
):
    """Regression: only the *target* status was checked, so a company could
    PATCH an application id it never saw in its list (still awaiting RS
    screening, screened out, withdrawn or closed) straight to HIRED,
    bypassing the admin screen. It must behave exactly like a missing row."""
    assert company_with_user.id is not None
    app = await _make_approved_application(session, job)
    app.status = hidden_status
    await session.flush()

    with pytest.raises(ApplicationNotFoundError):
        await update_application_status(
            job.id,
            app.id,
            ApplicationStatus.HIRED.value,
            company_with_user.id,
            session,
            actor_user_id=company_with_user.user_id,
        )

    await session.refresh(app)
    assert app.status == hidden_status
    assert await _audit_rows(session, "application.status_change") == []


@pytest.mark.asyncio
async def test_company_can_still_correct_its_own_decision(
    session: AsyncSession, job: Job, company_with_user: CompanyProfile
):
    """Statuses the company can see stay editable, e.g. undoing a mistaken
    rejection: the guard is about visibility, not about terminal states."""
    assert company_with_user.id is not None
    app = await _make_approved_application(session, job)
    app.status = ApplicationStatus.REJECTED_BY_COMPANY
    await session.flush()

    result = await update_application_status(
        job.id,
        app.id,
        ApplicationStatus.INTERVIEWING.value,
        company_with_user.id,
        session,
    )

    assert result.status == ApplicationStatus.INTERVIEWING.value


@pytest.mark.asyncio
async def test_company_list_hides_admin_stages(
    session: AsyncSession, job: Job, company_with_user: CompanyProfile
):
    """Applications in the RS-internal stages never appear in the company's list."""
    assert company_with_user.id is not None
    visible = await _make_approved_application(session, job)
    for i, status in enumerate(
        (ApplicationStatus.PENDING_CONTACT, ApplicationStatus.IN_ADMIN_REVIEW)
    ):
        candidate = CandidateProfile(
            full_name=f"Hidden {i}",
            email=f"hidden{i}@applicant.com",
            phone="0501234567",
        )
        session.add(candidate)
        await session.flush()
        session.add(
            Application(job_id=job.id, candidate_id=candidate.id, status=status)
        )
    await session.commit()

    apps = await list_job_applications(job.id, company_with_user.id, session)

    assert [a.id for a in apps] == [visible.id]
