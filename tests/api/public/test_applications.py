"""Tests for candidate application endpoints."""

from pathlib import Path
from unittest.mock import AsyncMock, patch

import pytest
from httpx import AsyncClient
from sqlalchemy import and_, select

from rs_shared.core.services.storage_local import LocalStorageProvider
from rs_shared.enums import ApplicationStatus, JobStatus
from rs_shared.models import (
    Application,
    AuditLog,
    CandidateProfile,
    CompanyProfile,
    Job,
)
from rs_shared.services.utils.legal import (
    CURRENT_PRIVACY_POLICY_VERSION,
    CURRENT_TERMS_OF_SERVICE_VERSION,
)
from tests.conftest import TestSessionLocal, make_docx_bomb

# Default resume payload for every apply-endpoint test that doesn't care
# about the resume specifically. The "live application requires a resume"
# invariant is enforced at the API layer, so every successful apply
# request must include either an upload or a candidate-profile fallback.
FAKE_RESUME = {"resume": ("resume.pdf", b"%PDF-1.4\x00" * 4, "application/pdf")}


_SUCCESS_FORM_DATA = {
    "full_name": "John Doe",
    "email": "john@example.com",
    "phone": "050-123-4567",
    "linkedin_url": "https://linkedin.com/in/johndoe",
    "service_concept": "I want to work on exciting projects",
    "salary_expectations": "100k-120k",
    "strength": "Problem solving",
    "growth_area": "Public speaking",
    "privacy_accepted": "true",
    "terms_accepted": "true",
}

# The apply endpoints never echo profile data (a guest apply may match an
# existing profile by email); tests read the outcome from the DB instead.
_SUBMITTED_BODY = {"status": "received"}


async def _profile_id_by_email(email: str) -> int:
    async with TestSessionLocal() as session:
        profile = (
            await session.execute(
                select(CandidateProfile).where(
                    CandidateProfile.email == email  # pyright: ignore[reportArgumentType]
                )
            )
        ).scalar_one()
        assert profile.id is not None
        return profile.id


@pytest.mark.asyncio
@patch("rs_shared.services.public._application_helpers.queue_email")
async def test_apply_endpoint_returns_201_without_profile_data(
    mock_enqueue_email,
    public_client: AsyncClient,
    published_job: Job,
):
    """Test successfully submitting an application via API."""
    mock_enqueue_email.return_value = "test-job-id"

    form_data = {"job_id": published_job.id, **_SUCCESS_FORM_DATA}

    response = await public_client.post(
        "/api/candidates/apply",
        data=form_data,
        files=FAKE_RESUME,
    )

    assert response.status_code == 201
    assert response.json() == _SUBMITTED_BODY

    async with TestSessionLocal() as session:
        profile = (
            await session.execute(
                select(CandidateProfile).where(
                    CandidateProfile.email == "john@example.com"  # pyright: ignore[reportArgumentType]
                )
            )
        ).scalar_one()
        assert profile.full_name == "John Doe"
        assert profile.phone == "050-123-4567"


@pytest.mark.asyncio
@patch("rs_shared.services.public._application_helpers.queue_email")
async def test_apply_endpoint_creates_candidate_with_consent_audit(
    mock_enqueue_email,
    public_client: AsyncClient,
    published_job: Job,
):
    """Submitting an application creates a CandidateProfile with consent recorded."""
    mock_enqueue_email.return_value = "test-job-id"

    form_data = {"job_id": published_job.id, **_SUCCESS_FORM_DATA}

    response = await public_client.post(
        "/api/candidates/apply",
        data=form_data,
        files=FAKE_RESUME,
    )

    assert response.status_code == 201

    async with TestSessionLocal() as session:
        result = await session.execute(
            select(CandidateProfile).where(
                CandidateProfile.email == "john@example.com"  # pyright: ignore[reportArgumentType]
            )
        )
        candidate = result.scalar_one_or_none()
        assert candidate is not None
        assert candidate.full_name == "John Doe"
        assert candidate.consent_given_at is not None
        assert candidate.consent_policy_version == CURRENT_PRIVACY_POLICY_VERSION


@pytest.mark.asyncio
@patch("rs_shared.services.public._application_helpers.queue_email")
async def test_apply_endpoint_creates_application_with_interview_fields(
    mock_enqueue_email,
    public_client: AsyncClient,
    published_job: Job,
):
    """Submitting an application persists the interview-question fields."""
    mock_enqueue_email.return_value = "test-job-id"

    form_data = {"job_id": published_job.id, **_SUCCESS_FORM_DATA}

    response = await public_client.post(
        "/api/candidates/apply",
        data=form_data,
        files=FAKE_RESUME,
    )

    assert response.status_code == 201

    async with TestSessionLocal() as session:
        result = await session.execute(
            select(CandidateProfile).where(
                CandidateProfile.email == "john@example.com"  # pyright: ignore[reportArgumentType]
            )
        )
        candidate = result.scalar_one_or_none()
        assert candidate is not None

        result = await session.execute(
            select(Application).where(
                and_(
                    Application.candidate_id == candidate.id,  # pyright: ignore[reportArgumentType]
                    Application.job_id == published_job.id,  # pyright: ignore[reportArgumentType]
                )
            )
        )
        application = result.scalar_one_or_none()
        assert application is not None
        assert application.status == ApplicationStatus.PENDING_ADMIN_REVIEW
        assert application.service_concept == "I want to work on exciting projects"
        assert application.salary_expectations == "100k-120k"
        assert application.strength == "Problem solving"
        assert application.growth_area == "Public speaking"


@pytest.mark.asyncio
@patch("rs_shared.services.public._application_helpers.queue_email")
@patch("rs_shared.services.public.applications.get_storage_provider")
async def test_apply_endpoint_with_resume(
    mock_storage_provider,
    mock_enqueue_email,
    public_client: AsyncClient,
    published_job: Job,
):
    """Test submitting an application with resume file upload."""
    mock_enqueue_email.return_value = "test-job-id"

    # Mock storage provider
    mock_storage = AsyncMock()
    mock_storage.upload_file = AsyncMock(return_value="resume-uuid-123.pdf")
    mock_storage_provider.return_value = mock_storage

    form_data = {
        "job_id": published_job.id,
        "full_name": "Jane Doe",
        "email": "jane@example.com",
        "phone": "050-987-6543",
        "privacy_accepted": "true",
        "terms_accepted": "true",
    }

    files = {"resume": ("resume.pdf", b"%PDF-1.4\x00" * 5, "application/pdf")}

    response = await public_client.post(
        "/api/candidates/apply",
        data=form_data,
        files=files,
    )

    assert response.status_code == 201
    assert response.json() == _SUBMITTED_BODY

    async with TestSessionLocal() as session:
        profile = (
            await session.execute(
                select(CandidateProfile).where(
                    CandidateProfile.email == "jane@example.com"  # pyright: ignore[reportArgumentType]
                )
            )
        ).scalar_one()
        assert profile.full_name == "Jane Doe"
        assert profile.resume_path == "resume-uuid-123.pdf"

    # Verify storage was called
    mock_storage.upload_file.assert_called_once()


@pytest.mark.asyncio
@patch("rs_shared.services.public._application_helpers.queue_email")
async def test_apply_endpoint_validation_error(
    mock_enqueue_email,
    public_client: AsyncClient,
    published_job: Job,
):
    """Test submitting an application with validation errors."""
    mock_enqueue_email.return_value = "test-job-id"

    # Missing required fields
    form_data = {
        "job_id": published_job.id,
        # Missing full_name and email
    }

    response = await public_client.post(
        "/api/candidates/apply",
        data=form_data,
        files=FAKE_RESUME,
    )

    assert response.status_code == 422  # Validation error


@pytest.mark.asyncio
@patch("rs_shared.services.public._application_helpers.queue_email")
@patch("rs_shared.services.public.applications.get_storage_provider")
async def test_apply_endpoint_invalid_file_type(
    mock_storage_provider,
    mock_enqueue_email,
    public_client: AsyncClient,
    published_job: Job,
):
    """Test submitting an application with invalid file type."""
    mock_enqueue_email.return_value = "test-job-id"

    form_data = {
        "job_id": published_job.id,
        "full_name": "John Doe",
        "email": "john@example.com",
        "phone": "050-000-0001",
        "privacy_accepted": "true",
        "terms_accepted": "true",
    }

    files = {
        "resume": ("resume.txt", b"fake content", "text/plain")  # Invalid file type
    }

    response = await public_client.post(
        "/api/candidates/apply",
        data=form_data,
        files=files,
    )

    assert response.status_code == 422
    assert response.json()["detail"] == "unsupported_file_type"


@pytest.mark.asyncio
@patch("rs_shared.services.public._application_helpers.queue_email")
@patch("rs_shared.services.public.applications.get_storage_provider")
async def test_apply_endpoint_file_size_limit(
    mock_storage_provider,
    mock_enqueue_email,
    public_client: AsyncClient,
    published_job: Job,
):
    """Test submitting an application with file exceeding size limit."""
    mock_enqueue_email.return_value = "test-job-id"

    form_data = {
        "job_id": published_job.id,
        "full_name": "John Doe",
        "email": "john@example.com",
        "phone": "050-000-0002",
        "privacy_accepted": "true",
        "terms_accepted": "true",
    }

    # Create file larger than 10MB
    large_file_content = b"x" * (11 * 1024 * 1024)  # 11MB
    files = {"resume": ("resume.pdf", large_file_content, "application/pdf")}

    response = await public_client.post(
        "/api/candidates/apply",
        data=form_data,
        files=files,
    )

    assert response.status_code == 413
    assert response.json()["detail"] == "file_too_large"


@pytest.mark.asyncio
@patch("rs_shared.services.public._application_helpers.queue_email")
@patch("rs_shared.services.public.applications.get_storage_provider")
async def test_apply_refuses_a_docx_zip_bomb(
    mock_storage_provider,
    mock_enqueue_email,
    public_client: AsyncClient,
    published_job: Job,
):
    """An anonymous apply is how a bomb reached the worker: it is refused at
    the door, nothing stored and no application made."""
    mock_enqueue_email.return_value = "test-job-id"
    storage = AsyncMock()
    mock_storage_provider.return_value = storage
    docx = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"

    response = await public_client.post(
        "/api/candidates/apply",
        data={**_SUCCESS_FORM_DATA, "job_id": published_job.id},
        files={"resume": ("cv.docx", make_docx_bomb(), docx)},
    )

    assert response.status_code == 422
    assert response.json()["detail"] == "invalid_application"
    storage.upload_file.assert_not_called()


_CREATES_APPLICATION_FORM_DATA = {
    "full_name": "John Doe",
    "email": "john@example.com",
    "phone": "050-000-0003",
    "privacy_accepted": "true",
    "terms_accepted": "true",
}


@pytest.mark.asyncio
@patch("rs_shared.services.public._application_helpers.queue_email")
async def test_apply_endpoint_creates_application_record(
    mock_enqueue_email,
    public_client: AsyncClient,
    published_job: Job,
):
    """Test that Application record is created when submitting via API."""
    mock_enqueue_email.return_value = "test-job-id"

    form_data = {"job_id": published_job.id, **_CREATES_APPLICATION_FORM_DATA}

    response = await public_client.post(
        "/api/candidates/apply",
        data=form_data,
        files=FAKE_RESUME,
    )

    assert response.status_code == 201
    candidate_id = await _profile_id_by_email("john@example.com")

    async with TestSessionLocal() as session:
        result = await session.execute(
            select(Application).where(
                and_(
                    Application.candidate_id == candidate_id,  # pyright: ignore[reportArgumentType]
                    Application.job_id == published_job.id,  # pyright: ignore[reportArgumentType]
                )
            )
        )
        application = result.scalar_one_or_none()
        assert application is not None
        assert application.status == ApplicationStatus.PENDING_ADMIN_REVIEW


@pytest.mark.asyncio
@patch("rs_shared.services.public._application_helpers.queue_email")
async def test_apply_endpoint_application_not_linked_to_user(
    mock_enqueue_email,
    public_client: AsyncClient,
    published_job: Job,
):
    """Regression for #604: anonymous apply must still produce a
    CandidateProfile with user_id IS NULL (no auth attached).
    """
    mock_enqueue_email.return_value = "test-job-id"

    form_data = {"job_id": published_job.id, **_CREATES_APPLICATION_FORM_DATA}

    response = await public_client.post(
        "/api/candidates/apply",
        data=form_data,
        files=FAKE_RESUME,
    )

    assert response.status_code == 201
    candidate_id = await _profile_id_by_email("john@example.com")

    async with TestSessionLocal() as session:
        profile_result = await session.execute(
            select(CandidateProfile).where(
                CandidateProfile.id == candidate_id  # pyright: ignore[reportArgumentType]
            )
        )
        profile = profile_result.scalar_one()
        assert profile.user_id is None, "anonymous apply must not link to a User"


@pytest.mark.asyncio
@patch("rs_shared.services.public._application_helpers.queue_email")
async def test_apply_endpoint_job_not_found(
    mock_enqueue_email,
    public_client: AsyncClient,
):
    """Test submitting an application for non-existent job."""
    mock_enqueue_email.return_value = "test-job-id"

    form_data = {
        "job_id": 999,  # Non-existent job ID
        "full_name": "John Doe",
        "email": "john@example.com",
        "phone": "050-000-0004",
        "privacy_accepted": "true",
        "terms_accepted": "true",
    }

    response = await public_client.post(
        "/api/candidates/apply",
        data=form_data,
        files=FAKE_RESUME,
    )

    assert response.status_code == 404
    assert response.json()["detail"] == "job_not_found"


@pytest.mark.asyncio
@patch("rs_shared.services.public._application_helpers.queue_email")
async def test_apply_endpoint_public_access(
    mock_enqueue_email,
    public_client: AsyncClient,
    published_job: Job,
):
    """Test that apply endpoint is publicly accessible (no auth required)."""
    mock_enqueue_email.return_value = "test-job-id"

    form_data = {
        "job_id": published_job.id,
        "full_name": "John Doe",
        "email": "john@example.com",
        "phone": "050-000-0005",
        "privacy_accepted": "true",
        "terms_accepted": "true",
    }

    # Should work without authentication
    response = await public_client.post(
        "/api/candidates/apply",
        data=form_data,
        files=FAKE_RESUME,
    )

    assert response.status_code == 201
    assert response.json() == _SUBMITTED_BODY


@pytest.mark.asyncio
@patch("rs_shared.services.public._application_helpers.queue_email")
async def test_apply_endpoint_reuses_existing_profile(
    mock_enqueue_email,
    public_client: AsyncClient,
    published_job: Job,
):
    """Test that API endpoint correctly handles duplicate email scenario."""
    mock_enqueue_email.return_value = "test-job-id"

    # Create a second job
    from rs_shared.models import CompanyProfile
    from tests.conftest import TestSessionLocal

    async with TestSessionLocal() as session:
        result = await session.execute(
            select(CompanyProfile).where(
                CompanyProfile.id == published_job.company_id  # pyright: ignore[reportArgumentType]
            )
        )
        company = result.scalar_one()
        assert company.id is not None

        job2 = Job(
            company_id=company.id,  # type: ignore[arg-type]
            title="Junior Python Developer",
            short_description="Short blurb for testing.",
            description="We are looking for a junior Python developer...",
            requirements=[
                {"text": "1+ years experience with Python"},
                {"text": "Req 2"},
                {"text": "Req 3"},
            ],
            location="Tel Aviv, Israel",
            salary_min=15000,
            salary_max=25000,
            status=JobStatus.PUBLISHED,
        )
        session.add(job2)
        await session.commit()
        await session.refresh(job2)
        job2_id = job2.id

    # First application
    form_data1 = {
        "job_id": published_job.id,
        "full_name": "John Doe",
        "email": "john@example.com",
        "phone": "050-000-0006",
        "privacy_accepted": "true",
        "terms_accepted": "true",
    }
    response1 = await public_client.post(
        "/api/candidates/apply",
        data=form_data1,
        files=FAKE_RESUME,
    )
    assert response1.status_code == 201
    candidate_id = await _profile_id_by_email("john@example.com")

    # Second application with same email for different job
    form_data2 = {
        "job_id": job2_id,
        "full_name": "John Smith",  # Different name
        "email": "john@example.com",  # Same email
        "phone": "050-000-0006",
        "privacy_accepted": "true",
        "terms_accepted": "true",
    }
    response2 = await public_client.post(
        "/api/candidates/apply",
        data=form_data2,
        files=FAKE_RESUME,
    )
    assert response2.status_code == 201  # Should succeed, not error
    # Nothing about the matched (pre-existing) profile is echoed back.
    assert response2.json() == _SUBMITTED_BODY

    # Same profile reused (both applications on it), but an unauthenticated
    # submitter can't rename it.
    async with TestSessionLocal() as session:
        profile = (
            await session.execute(
                select(CandidateProfile).where(
                    CandidateProfile.id == candidate_id  # pyright: ignore[reportArgumentType]
                )
            )
        ).scalar_one()
        assert profile.full_name == "John Doe"
        job_ids = (
            (
                await session.execute(
                    select(Application.job_id).where(
                        Application.candidate_id == candidate_id  # pyright: ignore[reportArgumentType]
                    )
                )
            )
            .scalars()
            .all()
        )
        assert set(job_ids) == {published_job.id, job2_id}


@pytest.mark.asyncio
@patch("rs_shared.services.public._application_helpers.queue_email")
async def test_apply_endpoint_duplicate_application_conflict(
    mock_enqueue_email,
    public_client: AsyncClient,
    published_job: Job,
):
    """Test that applying twice to same job returns HTTP 409 Conflict."""
    mock_enqueue_email.return_value = "test-job-id"

    # First application
    form_data = {
        "job_id": published_job.id,
        "full_name": "John Doe",
        "email": "john@example.com",
        "phone": "050-000-0007",
        "privacy_accepted": "true",
        "terms_accepted": "true",
    }
    response1 = await public_client.post(
        "/api/candidates/apply",
        data=form_data,
        files=FAKE_RESUME,
    )
    assert response1.status_code == 201

    # Try to apply again to same job with same email
    response2 = await public_client.post(
        "/api/candidates/apply",
        data=form_data,
        files=FAKE_RESUME,
    )

    # Verify: HTTP 409 Conflict — Sprint 11 / #606 returns structured detail.
    # The existing NEW application makes this an "editable" conflict and the
    # response carries the application_id so the frontend can redirect to
    # the inline editor.
    assert response2.status_code == 409
    detail = response2.json()["detail"]
    assert detail["error_code"] == "already_applied_editable"
    assert isinstance(detail["application_id"], int)


@pytest.mark.asyncio
@patch("rs_shared.services.public._application_helpers.queue_email")
async def test_apply_endpoint_requires_privacy_consent(
    mock_enqueue_email,
    public_client: AsyncClient,
    published_job: Job,
):
    """Test that submitting without privacy consent returns HTTP 400."""
    mock_enqueue_email.return_value = "test-job-id"

    form_data = {
        "job_id": published_job.id,
        "full_name": "John Doe",
        "email": "john@example.com",
        "phone": "050-000-0008",
        "privacy_accepted": "false",
        "terms_accepted": "true",
    }

    response = await public_client.post(
        "/api/candidates/apply",
        data=form_data,
        files=FAKE_RESUME,
    )

    assert response.status_code == 400
    assert response.json()["detail"] == "privacy_consent_required"


@pytest.mark.asyncio
@patch("rs_shared.services.public._application_helpers.queue_email")
async def test_apply_endpoint_writes_consent_audit_event(
    mock_enqueue_email,
    public_client: AsyncClient,
    published_job: Job,
):
    """Test that a candidate.consent audit event is recorded on application."""
    mock_enqueue_email.return_value = "test-job-id"

    form_data = {
        "job_id": published_job.id,
        "full_name": "Audit Candidate",
        "email": "audit@example.com",
        "phone": "050-000-0009",
        "privacy_accepted": "true",
        "terms_accepted": "true",
    }

    response = await public_client.post(
        "/api/candidates/apply",
        data=form_data,
        files=FAKE_RESUME,
    )
    assert response.status_code == 201
    candidate_id = await _profile_id_by_email("audit@example.com")

    async with TestSessionLocal() as session:
        result = await session.execute(
            select(AuditLog).where(
                AuditLog.action == "candidate.consent",  # pyright: ignore[reportArgumentType]
                AuditLog.target_type == "CandidateProfile",  # pyright: ignore[reportArgumentType]
                AuditLog.target_id == candidate_id,  # pyright: ignore[reportArgumentType]
            )
        )
        event = result.scalar_one_or_none()
        assert event is not None
        assert event.detail == f"policy_version={CURRENT_PRIVACY_POLICY_VERSION}"
        assert event.actor_user_id is None


@pytest.mark.asyncio
@patch("rs_shared.services.public._application_helpers.queue_email")
async def test_apply_endpoint_reapplication_keeps_profile_consent(
    mock_enqueue_email,
    public_client: AsyncClient,
    published_job: Job,
):
    """A guest re-apply records its consent in the audit log but leaves the
    profile's consent evidence as written by the first (original) apply."""
    mock_enqueue_email.return_value = "test-job-id"

    from rs_shared.models import CompanyProfile

    async with TestSessionLocal() as session:
        result = await session.execute(
            select(CompanyProfile).where(
                CompanyProfile.id == published_job.company_id  # pyright: ignore[reportArgumentType]
            )
        )
        company = result.scalar_one()
        from rs_shared.models import Job as JobModel

        job2 = JobModel(
            company_id=company.id,  # type: ignore[arg-type]
            title="Second Position",
            short_description="Short blurb for reapplication test.",
            description="Second job for consent reapplication test.",
            requirements=[
                {"text": "req 1"},
                {"text": "req 2"},
                {"text": "req 3"},
            ],
            location="Tel Aviv, Israel",
            salary_min=15000,
            salary_max=25000,
            status=JobStatus.PUBLISHED,
        )
        session.add(job2)
        await session.commit()
        await session.refresh(job2)
        job2_id = job2.id

    form_data1 = {
        "job_id": published_job.id,
        "full_name": "Repeat Candidate",
        "email": "repeat@example.com",
        "phone": "050-000-0010",
        "privacy_accepted": "true",
        "terms_accepted": "true",
    }
    resp1 = await public_client.post(
        "/api/candidates/apply",
        data=form_data1,
        files=FAKE_RESUME,
    )
    assert resp1.status_code == 201
    candidate_id = await _profile_id_by_email("repeat@example.com")

    async with TestSessionLocal() as session:
        result = await session.execute(
            select(CandidateProfile).where(
                CandidateProfile.id == candidate_id  # pyright: ignore[reportArgumentType]
            )
        )
        after_first = result.scalar_one()
        first_consent_at = after_first.consent_given_at

    form_data2 = {
        "job_id": job2_id,
        "full_name": "Repeat Candidate",
        "email": "repeat@example.com",
        "phone": "050-000-0010",
        "privacy_accepted": "true",
        "terms_accepted": "true",
    }
    resp2 = await public_client.post(
        "/api/candidates/apply",
        data=form_data2,
        files=FAKE_RESUME,
    )
    assert resp2.status_code == 201

    async with TestSessionLocal() as session:
        result = await session.execute(
            select(CandidateProfile).where(
                CandidateProfile.id == candidate_id  # pyright: ignore[reportArgumentType]
            )
        )
        after_second = result.scalar_one()
        assert after_second.consent_given_at is not None
        assert after_second.consent_policy_version == CURRENT_PRIVACY_POLICY_VERSION
        # Profile consent evidence is not rewritten by the second submission.
        assert after_second.consent_given_at == first_consent_at

        # Two audit events — one per application
        audit_result = await session.execute(
            select(AuditLog).where(
                AuditLog.action == "candidate.consent",  # pyright: ignore[reportArgumentType]
                AuditLog.target_id == candidate_id,  # pyright: ignore[reportArgumentType]
            )
        )
        events = audit_result.scalars().all()
        assert len(events) == 2


@pytest.mark.asyncio
@patch("rs_shared.services.public._application_helpers.queue_email")
async def test_apply_endpoint_requires_terms_consent(
    mock_enqueue_email,
    public_client: AsyncClient,
    published_job: Job,
):
    """Test that submitting without terms-of-service consent returns HTTP 400."""
    mock_enqueue_email.return_value = "test-job-id"

    form_data = {
        "job_id": published_job.id,
        "full_name": "John Doe",
        "email": "john@example.com",
        "phone": "050-000-0011",
        "privacy_accepted": "true",
        "terms_accepted": "false",
    }

    response = await public_client.post(
        "/api/candidates/apply",
        data=form_data,
        files=FAKE_RESUME,
    )

    assert response.status_code == 400
    assert response.json()["detail"] == "terms_consent_required"


@pytest.mark.asyncio
@patch("rs_shared.services.public._application_helpers.queue_email")
async def test_apply_endpoint_persists_tos_acceptance(
    mock_enqueue_email,
    public_client: AsyncClient,
    published_job: Job,
):
    """tos_accepted_at + tos_version + audit row are written on apply."""
    mock_enqueue_email.return_value = "test-job-id"

    form_data = {
        "job_id": published_job.id,
        "full_name": "ToS Candidate",
        "email": "tos@example.com",
        "phone": "050-000-0012",
        "privacy_accepted": "true",
        "terms_accepted": "true",
    }

    response = await public_client.post(
        "/api/candidates/apply",
        data=form_data,
        files=FAKE_RESUME,
    )
    assert response.status_code == 201
    candidate_id = await _profile_id_by_email("tos@example.com")

    async with TestSessionLocal() as session:
        result = await session.execute(
            select(CandidateProfile).where(
                CandidateProfile.id == candidate_id  # pyright: ignore[reportArgumentType]
            )
        )
        candidate = result.scalar_one()
        assert candidate.tos_accepted_at is not None
        assert candidate.tos_version == CURRENT_TERMS_OF_SERVICE_VERSION

        audit = await session.execute(
            select(AuditLog).where(
                AuditLog.action == "candidate.terms_accept",  # pyright: ignore[reportArgumentType]
                AuditLog.target_type == "CandidateProfile",  # pyright: ignore[reportArgumentType]
                AuditLog.target_id == candidate_id,  # pyright: ignore[reportArgumentType]
            )
        )
        event = audit.scalar_one_or_none()
        assert event is not None
        assert event.detail == f"terms_version={CURRENT_TERMS_OF_SERVICE_VERSION}"


# ── Sprint 11 / #606 — claim + logged-in API surfaces ─────────────────────────


@pytest.mark.asyncio
@patch("rs_shared.services.public._application_helpers.queue_email")
async def test_apply_with_password_creates_pending_candidate_user(
    mock_enqueue_email,
    public_client: AsyncClient,
    published_job: Job,
    test_db,
):
    """Anonymous claim: password supplied + no existing user → application
    persists AND a pending candidate User + ActivationToken are minted."""
    from rs_shared.enums import UserRole
    from rs_shared.models import ActivationToken, User

    mock_enqueue_email.return_value = "test-job-id"

    form_data = {
        "job_id": published_job.id,
        "full_name": "Claim Me",
        "email": "claim-me@example.com",
        "phone": "050-100-1000",
        "privacy_accepted": "true",
        "terms_accepted": "true",
        "password": "ClaimPass1!",  # pragma: allowlist secret
        "password_confirm": "ClaimPass1!",  # pragma: allowlist secret
    }
    resp = await public_client.post(
        "/api/candidates/apply",
        data=form_data,
        files=FAKE_RESUME,
    )
    assert resp.status_code == 201

    async with TestSessionLocal() as session:
        user = (
            await session.execute(
                select(User).where(User.email == "claim-me@example.com")  # type: ignore[arg-type]
            )
        ).scalar_one()
        assert user.role == UserRole.CANDIDATE
        assert user.is_active is False

        token = (
            await session.execute(
                select(ActivationToken).where(
                    ActivationToken.user_id == user.id  # type: ignore[arg-type]
                )
            )
        ).scalar_one()
        assert token.consent_policy_version is not None

        # Application landed, profile is still anonymous (user_id NULL —
        # activation will link it).
        profile = (
            await session.execute(
                select(CandidateProfile).where(
                    CandidateProfile.email == "claim-me@example.com"  # type: ignore[arg-type]
                )
            )
        ).scalar_one()
        assert profile.user_id is None


@pytest.mark.asyncio
@patch("rs_shared.services.public._application_helpers.queue_email")
async def test_apply_with_password_keeps_pending_users_password(
    mock_enqueue_email,
    public_client: AsyncClient,
    published_job: Job,
    test_db,
):
    """Claim path on an email that already has a *pending* candidate user:
    the application lands, but the claim password must not replace the
    pending account's password (same rule as re-registration)."""
    from rs_shared.core.infrastructure.security import (
        get_password_hash,
        is_password_valid,
    )
    from rs_shared.enums import UserRole
    from rs_shared.models import User

    mock_enqueue_email.return_value = "test-job-id"
    email = "pending-claim@example.com"
    async with TestSessionLocal() as session:
        session.add(
            User(
                email=email,
                hashed_password=get_password_hash(
                    "OldPass1!"
                ),  # pragma: allowlist secret
                role=UserRole.CANDIDATE,
                is_active=False,
            )
        )
        await session.commit()

    resp = await public_client.post(
        "/api/candidates/apply",
        data={
            "job_id": published_job.id,
            "full_name": "Someone Else",
            "email": email,
            "phone": "050-100-1001",
            "privacy_accepted": "true",
            "terms_accepted": "true",
            "password": "ClaimPass1!",  # pragma: allowlist secret
            "password_confirm": "ClaimPass1!",  # pragma: allowlist secret
        },
        files=FAKE_RESUME,
    )
    assert resp.status_code == 201

    async with TestSessionLocal() as session:
        user = (
            await session.execute(
                select(User).where(User.email == email)  # type: ignore[arg-type]
            )
        ).scalar_one()
        assert is_password_valid("OldPass1!", user.hashed_password)
        assert not is_password_valid("ClaimPass1!", user.hashed_password)


@pytest.mark.asyncio
@patch("rs_shared.services.public._application_helpers.queue_email")
async def test_apply_password_mismatch_rejected(
    mock_enqueue_email,
    public_client: AsyncClient,
    published_job: Job,
    test_db,
):
    """Password supplied but doesn't match confirmation → 400."""
    mock_enqueue_email.return_value = "test-job-id"

    form_data = {
        "job_id": published_job.id,
        "full_name": "Bad Confirm",
        "email": "bad-confirm@example.com",
        "phone": "050-200-2000",
        "privacy_accepted": "true",
        "terms_accepted": "true",
        "password": "FirstPass1!",  # pragma: allowlist secret
        "password_confirm": "OtherPass1!",  # pragma: allowlist secret
    }
    resp = await public_client.post(
        "/api/candidates/apply",
        data=form_data,
        files=FAKE_RESUME,
    )
    assert resp.status_code == 400
    assert resp.json()["detail"] == "passwords_do_not_match"


@pytest.mark.asyncio
@patch("rs_shared.services.public._application_helpers.queue_email")
async def test_apply_email_belongs_to_active_candidate_user_returns_409(
    mock_enqueue_email,
    public_client: AsyncClient,
    published_job: Job,
    test_db,
):
    """The email belongs to an active candidate User — apply rejected with a
    structured 409 the frontend can use to prompt 'please log in'."""
    from rs_shared.core.infrastructure.security import get_password_hash
    from rs_shared.enums import UserRole
    from rs_shared.models import User

    mock_enqueue_email.return_value = "test-job-id"

    async with TestSessionLocal() as session:
        session.add(
            User(
                email="taken-apply@example.com",
                hashed_password=get_password_hash(
                    "Secret1!"  # pragma: allowlist secret
                ),
                role=UserRole.CANDIDATE,
                is_active=True,
            )
        )
        await session.commit()

    form_data = {
        "job_id": published_job.id,
        "full_name": "Stranger",
        "email": "taken-apply@example.com",
        "phone": "050-300-3000",
        "privacy_accepted": "true",
        "terms_accepted": "true",
    }
    resp = await public_client.post(
        "/api/candidates/apply",
        data=form_data,
        files=FAKE_RESUME,
    )
    assert resp.status_code == 409
    assert resp.json()["detail"]["error_code"] == "email_already_registered"


@pytest.mark.asyncio
@patch("rs_shared.services.public._application_helpers.queue_email")
async def test_apply_returns_already_applied_locked_for_non_new_status(
    mock_enqueue_email,
    public_client: AsyncClient,
    published_job: Job,
    test_db,
):
    """Re-applying to a job with a non-NEW non-WITHDRAWN existing application
    returns 409 `already_applied_locked` with NO application_id."""
    mock_enqueue_email.return_value = "test-job-id"

    form_data = {
        "job_id": published_job.id,
        "full_name": "Twice Applied",
        "email": "twice@example.com",
        "phone": "050-400-4000",
        "privacy_accepted": "true",
        "terms_accepted": "true",
    }
    r1 = await public_client.post(
        "/api/candidates/apply",
        data=form_data,
        files=FAKE_RESUME,
    )
    assert r1.status_code == 201

    # Move the application past NEW (simulates admin engagement).
    async with TestSessionLocal() as session:
        app_row = (
            await session.execute(
                select(Application).where(  # pyright: ignore[reportArgumentType]
                    Application.job_id == published_job.id,
                )
            )
        ).scalar_one()
        app_row.status = ApplicationStatus.APPROVED_BY_ADMIN
        await session.commit()

    r2 = await public_client.post(
        "/api/candidates/apply",
        data=form_data,
        files=FAKE_RESUME,
    )
    assert r2.status_code == 409
    detail = r2.json()["detail"]
    assert detail["error_code"] == "already_applied_locked"
    assert "application_id" not in detail


@pytest.mark.asyncio
@patch("rs_shared.services.public._application_helpers.queue_email")
async def test_apply_without_resume_returns_422(
    mock_enqueue_email,
    public_client: AsyncClient,
    published_job: Job,
):
    """Anonymous apply with no resume → 422 with structured detail.

    The "live application requires a resume" invariant is enforced at the
    API layer (PR B). Anonymous applicants have no profile to fall back
    on, so the only signal is the uploaded file.
    """
    mock_enqueue_email.return_value = "test-job-id"
    form_data = {
        "job_id": published_job.id,
        "full_name": "No Resume",
        "email": "noresume@example.com",
        "phone": "050-000-0099",
        "privacy_accepted": "true",
        "terms_accepted": "true",
    }
    resp = await public_client.post("/api/candidates/apply", data=form_data)
    assert resp.status_code == 422
    assert resp.json()["detail"] == "resume_required"


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "job_status",
    [JobStatus.PENDING_APPROVAL, JobStatus.CLOSED],
)
@patch("rs_shared.services.public._application_helpers.queue_email")
async def test_apply_against_non_published_job_returns_404(
    mock_enqueue_email,
    public_client: AsyncClient,
    company_profile: CompanyProfile,
    job_status: JobStatus,
):
    """Regression for issue #649.

    A candidate that knows (or guesses) a job_id whose ``status`` is
    not ``PUBLISHED`` — pending admin approval, or already closed —
    must not be able to slip an application past the apply endpoint.
    Both branches collapse into the same 404 the response sends for a
    genuinely missing job ID so the caller can't probe ``status``
    transitions from the outside.
    """
    mock_enqueue_email.return_value = "test-job-id"

    async with TestSessionLocal() as session:
        from rs_shared.models import Job

        job = Job(
            company_id=company_profile.id,
            title="Hidden Job",
            short_description="Short blurb",
            description="Long enough description to satisfy validation.",
            requirements=[
                {"text": "Requirement 1"},
                {"text": "Requirement 2"},
                {"text": "Requirement 3"},
            ],
            location="Tel Aviv",
            salary_min=10000,
            salary_max=20000,
            status=job_status,
        )
        session.add(job)
        await session.commit()
        await session.refresh(job)
        job_id = job.id

    form_data = {
        "job_id": job_id,
        "full_name": "Probe",
        "email": "probe@example.com",
        "phone": "050-000-0123",
        "privacy_accepted": "true",
        "terms_accepted": "true",
    }
    resp = await public_client.post(
        "/api/candidates/apply",
        data=form_data,
        files=FAKE_RESUME,
    )

    assert resp.status_code == 404
    # No application row was created — confirm via DB lookup.
    async with TestSessionLocal() as session:
        result = await session.execute(
            select(Application).where(
                Application.job_id == job_id  # pyright: ignore[reportArgumentType]
            )
        )
        assert result.scalar_one_or_none() is None


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "field", ["service_concept", "salary_expectations", "strength", "growth_area"]
)
@patch("rs_shared.services.public._application_helpers.queue_email")
async def test_apply_text_field_over_2000_chars_returns_422(
    mock_enqueue_email,
    public_client: AsyncClient,
    published_job: Job,
    field: str,
):
    """Application text fields reject values exceeding 2000 characters."""
    mock_enqueue_email.return_value = "test-job-id"
    form_data = {
        "job_id": published_job.id,
        "full_name": "Max Length",
        "email": "maxlength@example.com",
        "phone": "050-000-0042",
        "privacy_accepted": "true",
        "terms_accepted": "true",
        field: "x" * 2001,
    }
    resp = await public_client.post(
        "/api/candidates/apply",
        data=form_data,
        files=FAKE_RESUME,
    )
    assert resp.status_code == 422


# ── Per-IP throttle (shared across both apply paths) ─────────────────────────


@pytest.mark.asyncio
async def test_apply_endpoints_share_a_per_ip_rate_limit(
    public_client: AsyncClient,
    published_job: Job,
):
    """Both apply paths draw from one 10/hour bucket per client IP; the
    11th request is rejected with the app's generic 429 body. Requests that
    fail validation still count, so these use a missing consent (400, no
    writes) to keep the test cheap."""
    from rs_api.infrastructure.limiter import limiter

    form = {
        "job_id": published_job.id,
        "full_name": "Rate Limited",
        "email": "rate@example.com",
        "phone": "050-000-0099",
        "privacy_accepted": "false",
        "terms_accepted": "true",
    }
    paths = ["/api/candidates/apply", f"/api/jobs/{published_job.id}/apply"]
    limiter.reset()
    try:
        with patch.object(limiter, "enabled", True):
            for i in range(10):
                resp = await public_client.post(
                    paths[i % 2], data=form, files=FAKE_RESUME
                )
                assert resp.status_code == 400, i
            resp = await public_client.post(paths[1], data=form, files=FAKE_RESUME)
            assert resp.status_code == 429
            assert resp.json() == {"detail": "too_many_requests"}
    finally:
        limiter.reset()


# ── Schema validation on the apply form (issue #1216) ────────────────────────


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("field", "value"),
    [
        ("linkedin_url", "https://evillinkedin.com/in/someone"),
        ("linkedin_url", "ftp://linkedin.com/in/someone"),
        ("phone", "123"),
    ],
)
@pytest.mark.parametrize("path", ["/api/candidates/apply", "/api/jobs/{job_id}/apply"])
@patch("rs_shared.services.public._application_helpers.queue_email")
async def test_apply_invalid_profile_field_returns_422_not_500(
    mock_enqueue_email,
    public_client: AsyncClient,
    published_job: Job,
    field: str,
    value: str,
    path: str,
):
    """A field rejected by CandidateProfileCreate is a 422 naming the field,
    never an unhandled ValidationError (500)."""
    mock_enqueue_email.return_value = "test-job-id"
    form_data = {**_SUCCESS_FORM_DATA, "job_id": published_job.id, field: value}
    resp = await public_client.post(
        path.format(job_id=published_job.id), data=form_data, files=FAKE_RESUME
    )
    assert resp.status_code == 422
    assert resp.json()["detail"] == {"error_code": "invalid_fields", "fields": [field]}


@pytest.mark.asyncio
@patch("rs_shared.services.public._application_helpers.queue_email")
async def test_apply_upgrades_http_linkedin_url_to_https(
    mock_enqueue_email,
    public_client: AsyncClient,
    published_job: Job,
):
    """The exact Sentry case from #1216: http:// is stored as https://."""
    mock_enqueue_email.return_value = "test-job-id"
    form_data = {
        **_SUCCESS_FORM_DATA,
        "email": "httplinkedin@example.com",
        "linkedin_url": "http://linkedin.com/in/someone",
    }
    resp = await public_client.post(
        f"/api/jobs/{published_job.id}/apply", data=form_data, files=FAKE_RESUME
    )
    assert resp.status_code == 201
    async with TestSessionLocal() as session:
        profile = await session.get(
            CandidateProfile, await _profile_id_by_email("httplinkedin@example.com")
        )
        assert profile is not None
        assert profile.linkedin_url == "https://linkedin.com/in/someone"


# ---------------------------------------------------------------------------
# A refused apply leaves no CV in storage
# ---------------------------------------------------------------------------


class _RecordingStorage(LocalStorageProvider):
    """Local storage that remembers every key it was asked to store."""

    def __init__(self, path: Path) -> None:
        super().__init__(storage_path=str(path))
        self.uploaded: list[str] = []

    async def upload_file(
        self, file_content: bytes, file_name: str, content_type: str | None = None
    ) -> str:
        key = await super().upload_file(file_content, file_name, content_type)
        self.uploaded.append(key)
        return key

    def stored_cvs(self) -> list[str]:
        root = self.storage_path
        return sorted(str(p.relative_to(root)) for p in (root / "resumes").iterdir())


@pytest.fixture
def cv_storage(tmp_path: Path):
    storage = _RecordingStorage(tmp_path)
    with patch(
        "rs_shared.services.public.applications.get_storage_provider",
        return_value=storage,
    ):
        yield storage


def _apply_form(job: Job, email: str, **extra: str) -> dict:
    return {
        "job_id": job.id,
        "full_name": "No Orphans",
        "email": email,
        "phone": "050-700-7000",
        "privacy_accepted": "true",
        "terms_accepted": "true",
        **extra,
    }


async def _referenced_cvs() -> list[str]:
    async with TestSessionLocal() as session:
        apps = await session.scalars(select(Application.resume_path))
        profiles = await session.scalars(select(CandidateProfile.resume_path))
        return sorted({p for p in [*apps, *profiles] if p})


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("status", "error_code"),
    [
        (ApplicationStatus.PENDING_ADMIN_REVIEW, "already_applied_editable"),
        (ApplicationStatus.APPROVED_BY_ADMIN, "already_applied_locked"),
    ],
)
@patch("rs_shared.services.public._application_helpers.queue_email")
async def test_reapply_refused_stores_no_cv(
    mock_enqueue_email,
    public_client: AsyncClient,
    published_job: Job,
    cv_storage: _RecordingStorage,
    status: ApplicationStatus,
    error_code: str,
):
    """The duplicate check runs before the upload: the refused second apply
    stores nothing, and the first application's CV is untouched."""
    form = _apply_form(published_job, "twice.cv@example.com")
    first = await public_client.post(
        "/api/candidates/apply", data=form, files=FAKE_RESUME
    )
    assert first.status_code == 201
    async with TestSessionLocal() as session:
        app_row = (
            await session.execute(
                select(Application).where(Application.job_id == published_job.id)  # pyright: ignore[reportArgumentType]
            )
        ).scalar_one()
        app_row.status = status
        await session.commit()

    second = await public_client.post(
        "/api/candidates/apply", data=form, files=FAKE_RESUME
    )

    assert second.status_code == 409
    assert second.json()["detail"]["error_code"] == error_code
    assert len(cv_storage.uploaded) == 1
    assert cv_storage.stored_cvs() == await _referenced_cvs() == cv_storage.uploaded


@pytest.mark.asyncio
@patch("rs_shared.services.public._application_helpers.queue_email")
async def test_apply_with_an_active_candidates_email_stores_no_cv(
    mock_enqueue_email,
    public_client: AsyncClient,
    published_job: Job,
    cv_storage: _RecordingStorage,
):
    from rs_shared.core.infrastructure.security import get_password_hash
    from rs_shared.enums import UserRole
    from rs_shared.models import User

    async with TestSessionLocal() as session:
        session.add(
            User(
                email="taken.cv@example.com",
                hashed_password=get_password_hash(
                    "Secret1!"  # pragma: allowlist secret
                ),
                role=UserRole.CANDIDATE,
                is_active=True,
            )
        )
        await session.commit()

    resp = await public_client.post(
        "/api/candidates/apply",
        data=_apply_form(published_job, "taken.cv@example.com"),
        files=FAKE_RESUME,
    )

    assert resp.status_code == 409
    assert resp.json()["detail"]["error_code"] == "email_already_registered"
    assert cv_storage.uploaded == []
    assert cv_storage.stored_cvs() == []


@pytest.mark.asyncio
@patch("rs_shared.services.public._application_helpers.queue_email")
async def test_apply_with_an_invalid_cv_stores_nothing(
    mock_enqueue_email,
    public_client: AsyncClient,
    published_job: Job,
    cv_storage: _RecordingStorage,
):
    resp = await public_client.post(
        "/api/candidates/apply",
        data=_apply_form(published_job, "forged.cv@example.com"),
        files={"resume": ("resume.pdf", b"not a pdf at all", "application/pdf")},
    )

    assert resp.status_code == 422
    assert cv_storage.uploaded == []
    assert cv_storage.stored_cvs() == []


@pytest.mark.asyncio
@patch("rs_shared.services.public._application_helpers.queue_email")
async def test_claim_refused_after_the_upload_removes_the_cv(
    mock_enqueue_email,
    public_client: AsyncClient,
    published_job: Job,
    cv_storage: _RecordingStorage,
):
    """The claim's own email check (here: a company's address) runs after the
    CV is stored. The apply rolls back and the stored CV goes with it."""
    from rs_shared.core.infrastructure.security import get_password_hash
    from rs_shared.enums import UserRole
    from rs_shared.models import User

    async with TestSessionLocal() as session:
        session.add(
            User(
                email="company.cv@example.com",
                hashed_password=get_password_hash(
                    "Secret1!"  # pragma: allowlist secret
                ),
                role=UserRole.COMPANY,
                is_active=True,
            )
        )
        await session.commit()

    resp = await public_client.post(
        "/api/candidates/apply",
        data=_apply_form(
            published_job,
            "company.cv@example.com",
            password="ClaimPass1!",  # pragma: allowlist secret
            password_confirm="ClaimPass1!",  # pragma: allowlist secret
        ),
        files=FAKE_RESUME,
    )

    assert resp.status_code == 409
    assert resp.json()["detail"]["error_code"] == "email_already_registered"
    assert len(cv_storage.uploaded) == 1
    assert cv_storage.stored_cvs() == []
    assert await _referenced_cvs() == []


@pytest.mark.asyncio
@patch("rs_shared.services.public._application_helpers.queue_email")
async def test_apply_failing_late_removes_the_cv(
    mock_enqueue_email,
    public_client: AsyncClient,
    published_job: Job,
    cv_storage: _RecordingStorage,
):
    """Any error after the upload rolls the apply back, and the CV with it."""
    with patch(
        "rs_shared.services.public.applications.send_application_emails",
        AsyncMock(side_effect=ValueError("late failure")),
    ):
        resp = await public_client.post(
            "/api/candidates/apply",
            data=_apply_form(published_job, "late.cv@example.com"),
            files=FAKE_RESUME,
        )

    assert resp.status_code == 422
    assert len(cv_storage.uploaded) == 1
    assert cv_storage.stored_cvs() == []
    assert await _referenced_cvs() == []


@pytest.mark.asyncio
@patch("rs_shared.services.public._application_helpers.queue_email")
async def test_a_successful_apply_keeps_its_cv(
    mock_enqueue_email,
    public_client: AsyncClient,
    published_job: Job,
    cv_storage: _RecordingStorage,
):
    resp = await public_client.post(
        "/api/candidates/apply",
        data=_apply_form(published_job, "kept.cv@example.com"),
        files=FAKE_RESUME,
    )

    assert resp.status_code == 201
    assert cv_storage.stored_cvs() == await _referenced_cvs() == cv_storage.uploaded
