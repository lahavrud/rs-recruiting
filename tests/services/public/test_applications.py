"""Unit tests for the public apply-to-job flow (src/services/applications.py)."""

from unittest.mock import AsyncMock, patch

import pytest
from sqlalchemy import select, text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncSession

from rs_shared.core.infrastructure.security import get_password_hash
from rs_shared.core.infrastructure.transactions import transactional
from rs_shared.enums import ApplicationStatus, JobStatus, UserRole
from rs_shared.models import Application, CandidateProfile, Job, User
from rs_shared.schemas import CandidateProfileCreate
from rs_shared.services.exceptions import (
    ApplicationAlreadyEditableError,
    ApplicationAlreadyLockedError,
    EmailAlreadyExistsError,
    JobNotFoundError,
)
from rs_shared.services.public.applications import (
    create_candidate_profile,
    get_candidate_profile,
)
from tests.conftest import assert_profile_lock_first, hold_profile_lock, recorded_sql

_PDF_BYTES = b"%PDF-1.4" + b"\x00" * 50


# ── Helpers ───────────────────────────────────────────────────────────────────


async def _make_published_job(
    session: AsyncSession,
    company_with_user,
    title: str = "Senior Python Developer",
) -> Job:
    """Create + persist a published job under the test company.

    Explicit ``status=PUBLISHED`` — the model defaults to
    ``PENDING_APPROVAL`` which the apply endpoint correctly rejects
    (issue #649). The name now matches what the helper actually does.
    """
    job = Job(
        company_id=company_with_user.id,
        title=title,
        short_description="Short blurb for testing.",
        description="We are looking for a senior Python developer...",
        requirements=[
            {"text": "5+ years experience"},
            {"text": "Req 2"},
            {"text": "Req 3"},
        ],
        location="Tel Aviv, Israel",
        salary_min=15000,
        salary_max=25000,
        status=JobStatus.PUBLISHED,
    )
    session.add(job)
    await session.commit()
    await session.refresh(job)
    assert job.id is not None
    return job


def _default_candidate(**overrides) -> CandidateProfileCreate:
    """Build a CandidateProfileCreate with sensible defaults; overrides as kwargs."""
    base = {
        "full_name": "John Doe",
        "email": "john@example.com",
        "phone": "050-000-0001",
    }
    base.update(overrides)
    return CandidateProfileCreate(**base)


# ── Happy paths ───────────────────────────────────────────────────────────────


@pytest.mark.asyncio
@patch("rs_shared.services.public._application_helpers.queue_email")
@patch("rs_shared.services.public.applications.get_storage_provider")
async def test_create_candidate_profile_success(
    mock_storage_provider,
    mock_enqueue_email,
    session: AsyncSession,
    company_with_user,
):
    """Successful apply (no resume): candidate + NEW Application row are persisted."""
    mock_enqueue_email.return_value = "test-job-id"
    job = await _make_published_job(session, company_with_user)

    candidate = await create_candidate_profile(
        candidate_data=_default_candidate(
            linkedin_url="https://linkedin.com/in/johndoe",
        ),
        job_id=job.id,
        session=session,
        service_concept="I want to work on exciting projects",
        salary_expectations="100k-120k",
    )

    assert candidate.id is not None
    assert candidate.full_name == "John Doe"
    assert candidate.linkedin_url == "https://linkedin.com/in/johndoe"
    assert candidate.resume_path is None

    application = (
        await session.execute(
            select(Application).where(  # pyright: ignore[reportArgumentType]
                Application.candidate_id == candidate.id,
                Application.job_id == job.id,
            )
        )
    ).scalar_one()
    assert application.status == ApplicationStatus.PENDING_ADMIN_REVIEW
    assert application.service_concept == "I want to work on exciting projects"
    assert application.salary_expectations == "100k-120k"


@pytest.mark.asyncio
@patch("rs_shared.services.public._application_helpers.queue_email")
@patch("rs_shared.services.public.applications.get_storage_provider")
async def test_create_candidate_profile_with_resume(
    mock_storage_provider,
    mock_enqueue_email,
    session: AsyncSession,
    company_with_user,
):
    """Resume file is uploaded via storage and its key lands on the profile."""
    mock_enqueue_email.return_value = "test-job-id"
    mock_storage = AsyncMock()
    mock_storage.upload_file = AsyncMock(return_value="resume-uuid-123.pdf")
    mock_storage_provider.return_value = mock_storage

    job = await _make_published_job(session, company_with_user)

    candidate_data = _default_candidate(full_name="Jane Doe", email="jane@example.com")
    candidate = await create_candidate_profile(
        candidate_data=candidate_data,
        job_id=job.id,
        resume_file=_PDF_BYTES,
        resume_filename="resume.pdf",
        session=session,
    )

    assert candidate.resume_path == "resume-uuid-123.pdf"
    mock_storage.upload_file.assert_called_once()
    call_kwargs = mock_storage.upload_file.call_args.kwargs
    assert call_kwargs["file_content"] == _PDF_BYTES
    # The key never carries the client's filename, only the checked extension.
    assert call_kwargs["file_name"] == "resumes/cv.pdf"


@pytest.mark.asyncio
@patch("rs_shared.services.public._application_helpers.queue_email")
@patch("rs_shared.services.public.applications.get_storage_provider")
async def test_apply_stores_a_cleaned_display_name(
    mock_storage_provider,
    mock_enqueue_email,
    session: AsyncSession,
    company_with_user,
):
    """The admin sees the applicant's filename: a bidi override in it would
    make ``cv<U+202E>fdp.exe`` read as ``cvexe.pdf``. It is stored without."""
    mock_enqueue_email.return_value = "test-job-id"
    mock_storage_provider.return_value = AsyncMock(
        upload_file=AsyncMock(return_value="resumes/u.pdf")
    )
    job = await _make_published_job(session, company_with_user)

    candidate = await create_candidate_profile(
        candidate_data=_default_candidate(email="bidi@example.com"),
        job_id=job.id,
        resume_file=_PDF_BYTES,
        resume_filename="dana\u202e\u0000 cv.pdf",
        session=session,
    )

    app_row = (
        await session.execute(
            select(Application).where(Application.candidate_id == candidate.id)  # pyright: ignore[reportArgumentType]
        )
    ).scalar_one()
    assert app_row.resume_filename == "dana cv.pdf"


# ── File-validation rejection paths ───────────────────────────────────────────


@pytest.mark.asyncio
@patch("rs_shared.services.public._application_helpers.queue_email")
@patch("rs_shared.services.public.applications.get_storage_provider")
async def test_create_candidate_profile_invalid_file(
    mock_storage_provider,
    mock_enqueue_email,
    session: AsyncSession,
    company_with_user,
):
    """A .txt resume is rejected before any storage call."""
    mock_enqueue_email.return_value = "test-job-id"
    job = await _make_published_job(session, company_with_user)

    with pytest.raises(ValueError, match="Invalid file type"):
        await create_candidate_profile(
            candidate_data=_default_candidate(),
            job_id=job.id,
            resume_file=b"fake content",
            resume_filename="resume.txt",
            session=session,
        )


@pytest.mark.asyncio
@patch("rs_shared.services.public._application_helpers.queue_email")
@patch("rs_shared.services.public.applications.get_storage_provider")
async def test_create_candidate_profile_forged_magic_bytes_rejected(
    mock_storage_provider,
    mock_enqueue_email,
    session: AsyncSession,
    company_with_user,
):
    """An exe renamed to .pdf is caught by the magic-byte check."""
    mock_enqueue_email.return_value = "test-job-id"
    job = await _make_published_job(session, company_with_user)

    exe_bytes = b"MZ" + b"\x00" * 100  # Windows PE header
    with pytest.raises(ValueError, match="does not match"):
        await create_candidate_profile(
            candidate_data=_default_candidate(email="forged@example.com"),
            job_id=job.id,
            resume_file=exe_bytes,
            resume_filename="resume.pdf",
            session=session,
        )


@pytest.mark.asyncio
@patch("rs_shared.services.public._application_helpers.queue_email")
@patch("rs_shared.services.public.applications.get_storage_provider")
async def test_create_candidate_profile_file_size_limit(
    mock_storage_provider,
    mock_enqueue_email,
    session: AsyncSession,
    company_with_user,
):
    """A >10 MB resume is rejected before the magic-byte check."""
    mock_enqueue_email.return_value = "test-job-id"
    job = await _make_published_job(session, company_with_user)

    with pytest.raises(ValueError, match="File size exceeds maximum"):
        await create_candidate_profile(
            candidate_data=_default_candidate(),
            job_id=job.id,
            resume_file=b"x" * (11 * 1024 * 1024),
            resume_filename="resume.pdf",
            session=session,
        )


# ── Email side effects ────────────────────────────────────────────────────────


@pytest.mark.asyncio
@patch("rs_shared.services.public._application_helpers.queue_email")
async def test_create_candidate_profile_sends_candidate_confirmation_email(
    mock_enqueue_email,
    session: AsyncSession,
    company_with_user,
):
    """The candidate gets a Hebrew HTML confirmation email after a successful apply."""
    mock_enqueue_email.return_value = "test-job-id"
    job = await _make_published_job(session, company_with_user)

    async with transactional(session):
        await create_candidate_profile(
            candidate_data=_default_candidate(phone="050-123-4567"),
            job_id=job.id,
            session=session,
        )

    candidate_call = mock_enqueue_email.call_args_list[0].kwargs
    assert candidate_call["to"] == "john@example.com"
    assert "John Doe" in candidate_call["body"]
    assert "John Doe" in candidate_call["html_body"]
    assert job.title in candidate_call["html_body"]
    assert "התקבלה" in candidate_call["subject"]


@pytest.mark.asyncio
@patch("rs_shared.services.public._application_helpers.queue_email")
async def test_create_candidate_profile_does_not_email_admins(
    mock_enqueue_email,
    session: AsyncSession,
    company_with_user,
    monkeypatch,
):
    """Admins hear about applications in the daily digest, not one email each.

    Regression for #1159: every application used to email every admin
    immediately. Only the candidate's own confirmation is queued now.
    """
    from rs_shared.core.infrastructure.config import settings as runtime_settings
    from rs_shared.core.infrastructure.security import get_password_hash
    from rs_shared.enums import UserRole
    from rs_shared.models import User

    monkeypatch.setattr(
        runtime_settings, "admin_notification_email", "ops@rsrecruit.test"
    )
    mock_enqueue_email.return_value = "test-job-id"
    session.add(
        User(
            email="admin@test.com",
            hashed_password=get_password_hash("password"),
            role=UserRole.ADMIN,
            is_active=True,
        )
    )
    await session.commit()
    job = await _make_published_job(session, company_with_user)

    async with transactional(session):
        await create_candidate_profile(
            candidate_data=_default_candidate(phone="050-123-4567"),
            job_id=job.id,
            session=session,
        )

    recipients = [call.kwargs["to"] for call in mock_enqueue_email.call_args_list]
    assert recipients == ["john@example.com"]


# ── Argument validation ───────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_create_candidate_profile_job_not_found(session: AsyncSession):
    with pytest.raises(JobNotFoundError, match="Job with ID 999 not found"):
        await create_candidate_profile(
            candidate_data=_default_candidate(),
            job_id=999,
            session=session,
        )


@pytest.mark.asyncio
async def test_create_candidate_profile_session_required():
    with pytest.raises(ValueError, match="Database session is required"):
        await create_candidate_profile(
            candidate_data=_default_candidate(),
            job_id=1,
            session=None,  # type: ignore[arg-type]
        )


# ── Re-apply behavior (guest re-apply never modifies the matched profile) ────


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "first_overrides, second_overrides, expected",
    [
        # Same data twice — verifies profile reuse + 2 applications.
        ({}, {}, {"full_name": "John Doe", "linkedin_url": None}),
        # A guest can't rename someone else's profile by reusing their email.
        (
            {},
            {"full_name": "John Smith", "phone": "050-000-0002"},
            {"full_name": "John Doe", "phone": "050-000-0001", "linkedin_url": None},
        ),
        # ...nor fill in fields the profile doesn't have yet.
        (
            {},
            {"linkedin_url": "https://linkedin.com/in/someone-else"},
            {"full_name": "John Doe", "linkedin_url": None},
        ),
    ],
    ids=["same-data", "name-phone-unchanged", "linkedin-not-filled"],
)
@patch("rs_shared.services.public._application_helpers.queue_email")
async def test_create_candidate_profile_reapply_updates_profile(
    mock_enqueue_email,
    first_overrides,
    second_overrides,
    expected,
    session: AsyncSession,
    company_with_user,
):
    """A guest re-apply with the same email reuses the profile but leaves it as-is."""
    mock_enqueue_email.return_value = "test-job-id"
    job1 = await _make_published_job(session, company_with_user, title="Senior")
    job2 = await _make_published_job(session, company_with_user, title="Junior")

    first = await create_candidate_profile(
        candidate_data=_default_candidate(**first_overrides),
        job_id=job1.id,
        session=session,
    )
    second = await create_candidate_profile(
        candidate_data=_default_candidate(**second_overrides),
        job_id=job2.id,
        session=session,
    )

    assert second.id == first.id
    for field, value in expected.items():
        assert getattr(second, field) == value

    applications = (
        (
            await session.execute(
                select(Application).where(  # pyright: ignore[reportArgumentType]
                    Application.candidate_id == first.id,
                )
            )
        )
        .scalars()
        .all()
    )
    assert {a.job_id for a in applications} == {job1.id, job2.id}


@pytest.mark.asyncio
@patch("rs_shared.services.public._application_helpers.queue_email")
@patch("rs_shared.services.public.applications.get_storage_provider")
async def test_create_candidate_profile_does_not_overwrite_resume(
    mock_storage_provider,
    mock_enqueue_email,
    session: AsyncSession,
    company_with_user,
):
    """Re-applying with a new resume keeps the original resume_path on the profile."""
    mock_enqueue_email.return_value = "test-job-id"
    mock_storage = AsyncMock()
    mock_storage_provider.return_value = mock_storage

    job1 = await _make_published_job(session, company_with_user, title="Senior")
    job2 = await _make_published_job(session, company_with_user, title="Junior")

    mock_storage.upload_file = AsyncMock(return_value="resume1.pdf")
    first = await create_candidate_profile(
        candidate_data=_default_candidate(),
        job_id=job1.id,
        resume_file=_PDF_BYTES,
        resume_filename="resume1.pdf",
        session=session,
    )
    assert first.resume_path == "resume1.pdf"

    mock_storage.upload_file = AsyncMock(return_value="resume2.pdf")
    second = await create_candidate_profile(
        candidate_data=_default_candidate(),
        job_id=job2.id,
        resume_file=_PDF_BYTES,
        resume_filename="resume2.pdf",
        session=session,
    )

    assert second.id == first.id
    assert second.resume_path == "resume1.pdf"  # original kept


@pytest.mark.asyncio
@patch("rs_shared.services.public._application_helpers.queue_email")
async def test_guest_reapply_keeps_original_consent_record(
    mock_enqueue_email,
    session: AsyncSession,
    company_with_user,
):
    """A second guest apply under the same email must not rewrite the
    profile's consent evidence (IP / UA / timestamp) with its own values."""
    mock_enqueue_email.return_value = "test-job-id"
    job1 = await _make_published_job(session, company_with_user, title="Senior")
    job2 = await _make_published_job(session, company_with_user, title="Junior")

    await create_candidate_profile(
        candidate_data=_default_candidate(),
        job_id=job1.id,
        session=session,
        consent_ip="203.0.113.1",
        consent_ua="first-ua",
    )
    profile = (
        await session.execute(
            select(CandidateProfile).where(
                CandidateProfile.email == "john@example.com"  # pyright: ignore[reportArgumentType]
            )
        )
    ).scalar_one()
    first_consent_at = profile.consent_given_at

    await create_candidate_profile(
        candidate_data=_default_candidate(full_name="Someone Else"),
        job_id=job2.id,
        session=session,
        consent_ip="198.51.100.66",
        consent_ua="second-ua",
    )
    await session.refresh(profile)

    assert profile.consent_ip == "203.0.113.1"
    assert profile.consent_user_agent == "first-ua"
    assert profile.consent_given_at == first_consent_at
    assert profile.full_name == "John Doe"


# ── Duplicate / fan-out invariants ────────────────────────────────────────────


@pytest.mark.asyncio
@patch("rs_shared.services.public._application_helpers.queue_email")
async def test_create_candidate_profile_duplicate_application_raises_error(
    mock_enqueue_email,
    session: AsyncSession,
    company_with_user,
):
    """Applying twice to the same job raises ApplicationAlreadyEditableError
    (Sprint 11 / #606). The first application is NEW, so the conflict carries
    its application_id so the frontend can redirect into the inline editor."""

    mock_enqueue_email.return_value = "test-job-id"
    job = await _make_published_job(session, company_with_user)

    await create_candidate_profile(
        candidate_data=_default_candidate(),
        job_id=job.id,
        session=session,
    )

    with pytest.raises(ApplicationAlreadyEditableError) as exc_info:
        await create_candidate_profile(
            candidate_data=_default_candidate(),
            job_id=job.id,
            session=session,
        )
    assert exc_info.value.application_id is not None


@pytest.mark.asyncio
@patch("rs_shared.services.public._application_helpers.queue_email")
async def test_one_profile_can_have_many_applications(
    mock_enqueue_email,
    session: AsyncSession,
    company_with_user,
):
    """One candidate profile can fan out into many Application rows across jobs."""
    mock_enqueue_email.return_value = "test-job-id"
    jobs = [
        await _make_published_job(session, company_with_user, title=f"Job {i + 1}")
        for i in range(5)
    ]

    for job in jobs:
        candidate = await create_candidate_profile(
            candidate_data=_default_candidate(),
            job_id=job.id,
            session=session,
        )

    applications = (
        (
            await session.execute(
                select(Application).where(  # pyright: ignore[reportArgumentType]
                    Application.candidate_id == candidate.id,
                )
            )
        )
        .scalars()
        .all()
    )
    assert len(applications) == 5
    assert {a.job_id for a in applications} == {job.id for job in jobs}


# ── Sprint 11 / #606 — claim + logged-in + duplicate semantics ─────────────────


@pytest.mark.asyncio
@patch("rs_shared.services.public._application_helpers.queue_email")
async def test_resume_snapshot_is_written_to_application(
    mock_enqueue_email,
    session: AsyncSession,
    company_with_user,
):
    """Every NEW Application must carry the resume path that was uploaded
    with it — the per-application snapshot is the #604 contract."""
    mock_enqueue_email.return_value = "test-job-id"
    job = await _make_published_job(session, company_with_user)

    storage = AsyncMock()
    storage.upload_file = AsyncMock(return_value="uploads/resumes/snap.pdf")
    with patch(
        "rs_shared.services.public.applications.get_storage_provider",
        return_value=storage,
    ):
        candidate = await create_candidate_profile(
            candidate_data=_default_candidate(),
            job_id=job.id,
            resume_file=_PDF_BYTES,
            resume_filename="snap.pdf",
            session=session,
        )

    app_row = (
        await session.execute(
            select(Application).where(  # pyright: ignore[reportArgumentType]
                Application.candidate_id == candidate.id,
            )
        )
    ).scalar_one()
    assert app_row.resume_path == "uploads/resumes/snap.pdf"


@pytest.mark.asyncio
@patch("rs_shared.services.public._application_helpers.queue_email")
async def test_active_candidate_email_blocks_anonymous_apply(
    mock_enqueue_email,
    session: AsyncSession,
    company_with_user,
):
    """If the email belongs to an active candidate User, the apply is rejected
    even without a password — the visitor should log in instead (#606)."""
    mock_enqueue_email.return_value = "test-job-id"
    job = await _make_published_job(session, company_with_user)

    session.add(
        User(
            email="taken@example.com",
            hashed_password=get_password_hash("Secret1!"),  # pragma: allowlist secret
            role=UserRole.CANDIDATE,
            is_active=True,
        )
    )
    await session.commit()

    with pytest.raises(EmailAlreadyExistsError):
        await create_candidate_profile(
            candidate_data=_default_candidate(email="taken@example.com"),
            job_id=job.id,
            session=session,
        )


@pytest.mark.asyncio
@patch("rs_shared.services.public._application_helpers.queue_email")
async def test_withdrawn_does_not_block_reapply(
    mock_enqueue_email,
    session: AsyncSession,
    company_with_user,
):
    """A WITHDRAWN application is invisible to the duplicate-apply check —
    candidates can re-apply after withdrawing (#604 partial unique index)."""
    mock_enqueue_email.return_value = "test-job-id"
    job = await _make_published_job(session, company_with_user)

    first = await create_candidate_profile(
        candidate_data=_default_candidate(),
        job_id=job.id,
        session=session,
    )

    # Mark the first application as withdrawn directly (simulates #610 path).
    app_row = (
        await session.execute(
            select(Application).where(  # pyright: ignore[reportArgumentType]
                Application.candidate_id == first.id,
            )
        )
    ).scalar_one()
    app_row.status = ApplicationStatus.WITHDRAWN
    await session.commit()

    # Fresh apply by the same candidate to the same job should succeed.
    second_candidate = await create_candidate_profile(
        candidate_data=_default_candidate(),
        job_id=job.id,
        session=session,
    )
    assert second_candidate.id == first.id
    active_apps = (
        (
            await session.execute(
                select(Application).where(  # pyright: ignore[reportArgumentType]
                    Application.candidate_id == first.id,
                    Application.status != ApplicationStatus.WITHDRAWN,
                )
            )
        )
        .scalars()
        .all()
    )
    assert len(active_apps) == 1


@pytest.mark.asyncio
@patch("rs_shared.services.public._application_helpers.queue_email")
async def test_non_new_blocking_application_raises_locked(
    mock_enqueue_email,
    session: AsyncSession,
    company_with_user,
):
    """Once admin moves the application past NEW, re-apply is locked — the
    error carries no application_id (candidates can't navigate to it, per
    Sprint 11 no-status-leak rule)."""
    mock_enqueue_email.return_value = "test-job-id"
    job = await _make_published_job(session, company_with_user)

    candidate = await create_candidate_profile(
        candidate_data=_default_candidate(),
        job_id=job.id,
        session=session,
    )
    app_row = (
        await session.execute(
            select(Application).where(  # pyright: ignore[reportArgumentType]
                Application.candidate_id == candidate.id,
            )
        )
    ).scalar_one()
    app_row.status = ApplicationStatus.APPROVED_BY_ADMIN
    await session.commit()

    with pytest.raises(ApplicationAlreadyLockedError):
        await create_candidate_profile(
            candidate_data=_default_candidate(),
            job_id=job.id,
            session=session,
        )


@pytest.mark.asyncio
@patch("rs_shared.services.public._application_helpers.queue_email")
async def test_logged_in_candidate_apply_uses_session_email(
    mock_enqueue_email,
    session: AsyncSession,
    company_with_user,
):
    """A logged-in candidate's session email overrides whatever the form
    submitted, so a malicious form can't spoof another user's email."""
    mock_enqueue_email.return_value = "test-job-id"
    job = await _make_published_job(session, company_with_user)

    user = User(
        email="session@example.com",
        hashed_password=get_password_hash("Secret1!"),  # pragma: allowlist secret
        role=UserRole.CANDIDATE,
        is_active=True,
    )
    session.add(user)
    await session.flush()
    profile = CandidateProfile(
        user_id=user.id,
        full_name="Session User",
        email="session@example.com",
        phone="050-000-1111",
    )
    session.add(profile)
    await session.commit()

    result = await create_candidate_profile(
        candidate_data=_default_candidate(email="someone-else@example.com"),
        job_id=job.id,
        session=session,
        candidate_user=user,
    )
    # The candidate row used is the session user's profile, ignoring the
    # form email.
    assert result.id == profile.id
    assert result.email == "session@example.com"


@pytest.mark.asyncio
@patch("rs_shared.services.public._application_helpers.queue_email")
async def test_logged_in_apply_uses_the_account_profile_over_a_case_variant(
    mock_enqueue_email,
    session: AsyncSession,
    company_with_user,
):
    """The pair main left behind: a guest profile kept the typed case
    (``Dana@Example.com``, with an application), and activation then made a
    second, lowercase profile linked to the account. A logged-in apply must
    land on the account's profile, not the guest one."""
    mock_enqueue_email.return_value = "test-job-id"
    job = await _make_published_job(session, company_with_user)
    other_job = await _make_published_job(session, company_with_user)
    guest = CandidateProfile(
        full_name="Dana Guest", email="Dana.Pair@Example.com", phone="050-000-3333"
    )
    session.add(guest)
    await session.flush()
    session.add(
        Application(
            job_id=other_job.id,
            candidate_id=guest.id,
            status=ApplicationStatus.PENDING_ADMIN_REVIEW,
        )
    )
    user = User(
        email="dana.pair@example.com",
        hashed_password=get_password_hash("Secret1!"),  # pragma: allowlist secret
        role=UserRole.CANDIDATE,
        is_active=True,
    )
    session.add(user)
    await session.flush()
    linked = CandidateProfile(
        user_id=user.id,
        full_name="Dana Account",
        email="dana.pair@example.com",
        phone="050-000-4444",
    )
    session.add(linked)
    await session.commit()

    result = await create_candidate_profile(
        candidate_data=_default_candidate(email="dana.pair@example.com"),
        job_id=job.id,
        session=session,
        candidate_user=user,
    )

    assert result.id == linked.id
    await session.refresh(guest)
    assert guest.user_id is None
    assert guest.full_name == "Dana Guest"


# ── get_candidate_profile ────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_get_candidate_profile_returns_linked_profile(session: AsyncSession):
    """get_candidate_profile finds the CandidateProfile linked to the user."""
    user = User(
        email="linked@example.com",
        hashed_password=get_password_hash("Secret1!"),  # pragma: allowlist secret
        role=UserRole.CANDIDATE,
        is_active=True,
    )
    session.add(user)
    await session.flush()
    profile = CandidateProfile(
        user_id=user.id,
        full_name="Linked Candidate",
        email="linked@example.com",
        phone="050-000-2222",
    )
    session.add(profile)
    await session.commit()
    await session.refresh(profile)

    result = await get_candidate_profile(user.id, session)

    assert result is not None
    assert result.id == profile.id


@pytest.mark.asyncio
async def test_get_candidate_profile_returns_none_when_unlinked(
    session: AsyncSession,
):
    """get_candidate_profile returns None when the user has no profile."""
    user = User(
        email="unlinked@example.com",
        hashed_password=get_password_hash("Secret1!"),  # pragma: allowlist secret
        role=UserRole.CANDIDATE,
        is_active=True,
    )
    session.add(user)
    await session.commit()
    await session.refresh(user)

    result = await get_candidate_profile(user.id, session)

    assert result is None


# ── Outbox durability ─────────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_apply_commits_its_outbox_rows(
    session: AsyncSession,
    company_with_user,
    session_local_factory,
):
    """Regression: the apply emails must be queued INSIDE the apply transaction.

    They were briefly queued from a ``defer_after_commit`` hook. A hook runs
    after the commit, so ``queue_email``'s outbox insert autobegan a fresh
    transaction that nobody committed — the row was discarded when the request
    session closed and both emails were silently dropped.

    Two things make this test able to catch that, where the rest of this file
    cannot: it runs the REAL ``queue_email`` (the autouse ``mock_enqueue_email``
    fixture patches it out everywhere else), and it asserts from a SEPARATE
    session. The apply session can see its own uncommitted insert, so checking
    through it would pass even while production loses the mail.
    """
    from rs_shared.core.tasks import queue_email as real_queue_email
    from rs_shared.models import EmailOutbox

    job = await _make_published_job(session, company_with_user)

    with (
        patch(
            "rs_shared.services.public._application_helpers.queue_email",
            real_queue_email,
        ),
        # Stop the post-commit nudge from running the send inline (SQS is unset
        # in tests) — this test is about the row being committed, not delivery.
        patch(
            "rs_shared.core.tasks.enqueue_send_outbox_email_task",
            new_callable=AsyncMock,
        ),
        patch("rs_shared.services.public.applications.get_storage_provider"),
    ):
        async with transactional(session):
            await create_candidate_profile(
                candidate_data=_default_candidate(email="outbox@example.com"),
                job_id=job.id,
                session=session,
            )

    async with session_local_factory() as fresh:
        rows = list((await fresh.execute(select(EmailOutbox))).scalars().all())

    recipients = {addr for row in rows for addr in row.to_addrs}
    assert "outbox@example.com" in recipients, (
        "the candidate's confirmation email was never committed to the outbox"
    )


# ── Per-address confirmation cap ──────────────────────────────────────────────


@pytest.mark.asyncio
@patch("rs_shared.services.public._application_helpers.queue_email")
async def test_confirmation_emails_capped_per_address_per_day(
    mock_enqueue_email,
    session: AsyncSession,
    company_with_user,
):
    """The public form can't be used to flood one inbox: after 5
    confirmations in 24h the candidate email is skipped, while the
    application is still recorded."""
    jobs = [
        await _make_published_job(session, company_with_user, title=f"Role {i}")
        for i in range(6)
    ]
    for job in jobs:
        await create_candidate_profile(
            candidate_data=_default_candidate(),
            job_id=job.id,
            session=session,
        )

    to_candidate = [
        c
        for c in mock_enqueue_email.await_args_list
        if c.kwargs.get("to") == "john@example.com"
    ]
    assert len(to_candidate) == 5

    applications = (
        (
            await session.execute(
                select(Application)
                .join(CandidateProfile)
                .where(CandidateProfile.email == "john@example.com")  # pyright: ignore[reportArgumentType]
            )
        )
        .scalars()
        .all()
    )
    assert len(applications) == 6


@pytest.mark.asyncio
@patch("rs_shared.services.public._application_helpers.queue_email")
@patch("rs_shared.services.public.applications.get_storage_provider")
async def test_create_candidate_profile_audits_application_create(
    mock_storage_provider,
    mock_enqueue_email,
    session: AsyncSession,
    company_with_user,
):
    """Every apply leaves an application.create row, ids only, with the IP."""
    from rs_shared.models import AuditLog

    job = await _make_published_job(session, company_with_user)

    candidate = await create_candidate_profile(
        candidate_data=_default_candidate(),
        job_id=job.id,
        session=session,
        consent_ip="203.0.113.7",
    )

    application = (
        await session.execute(
            select(Application).where(Application.candidate_id == candidate.id)  # pyright: ignore[reportArgumentType]
        )
    ).scalar_one()
    [row] = (
        (
            await session.execute(
                select(AuditLog).where(AuditLog.action == "application.create")  # pyright: ignore[reportArgumentType]
            )
        )
        .scalars()
        .all()
    )
    assert (row.target_type, row.target_id) == ("Application", application.id)
    assert row.actor_user_id is None  # guest apply
    assert row.detail == f"source=apply,job_id={job.id}"
    assert row.ip_address == "203.0.113.7"


async def _candidate_with_cv(
    session: AsyncSession, key: str
) -> tuple[User, CandidateProfile]:
    user = User(
        email="locked.cv@example.com",
        hashed_password=get_password_hash("Secret1!"),  # pragma: allowlist secret
        role=UserRole.CANDIDATE,
        is_active=True,
    )
    session.add(user)
    await session.flush()
    profile = CandidateProfile(
        user_id=user.id,
        full_name="Locked Cv",
        email="locked.cv@example.com",
        phone="050-000-5555",
        resume_path=key,
        resume_filename="cv.pdf",
    )
    session.add(profile)
    await session.commit()
    return user, profile


@pytest.mark.asyncio
@patch("rs_shared.services.public._application_helpers.queue_email")
async def test_logged_in_apply_takes_the_fallback_cv_under_the_profile_lock(
    mock_enqueue_email, session: AsyncSession, company_with_user
):
    """The handler read the profile's CV before the transaction; an admin
    replace may have moved it since. The application gets the CV the profile
    holds under the lock, never the stale key (which may be deleted)."""
    mock_enqueue_email.return_value = "test-job-id"
    job = await _make_published_job(session, company_with_user)
    user, profile = await _candidate_with_cv(session, "resumes/new.pdf")

    with recorded_sql() as statements:
        async with transactional(session):
            await create_candidate_profile(
                candidate_data=_default_candidate(email=user.email),
                job_id=job.id,
                session=session,
                candidate_user=user,
                fallback_resume_path="resumes/stale.pdf",
                fallback_resume_filename="stale.pdf",
            )
    assert_profile_lock_first(statements)
    app_row = (
        await session.execute(
            select(Application).where(Application.candidate_id == profile.id)  # pyright: ignore[reportArgumentType]
        )
    ).scalar_one()
    assert (app_row.resume_path, app_row.resume_filename) == (
        "resumes/new.pdf",
        "cv.pdf",
    )


@pytest.mark.asyncio
@patch("rs_shared.services.public._application_helpers.queue_email")
async def test_logged_in_apply_waits_for_a_held_profile_lock(
    mock_enqueue_email, session: AsyncSession, company_with_user
):
    """An admin replace holding the profile makes the apply wait, so the file
    it releases can't be picked up by the new application meanwhile."""
    mock_enqueue_email.return_value = "test-job-id"
    job = await _make_published_job(session, company_with_user)
    user, profile = await _candidate_with_cv(session, "resumes/cv.pdf")
    async with hold_profile_lock(profile.id):  # pyright: ignore[reportArgumentType]
        await session.execute(text("SET LOCAL lock_timeout = '300ms'"))
        with pytest.raises(DBAPIError, match="lock"):
            await create_candidate_profile(
                candidate_data=_default_candidate(email=user.email),
                job_id=job.id,
                session=session,
                candidate_user=user,
            )


@pytest.mark.asyncio
async def test_logged_in_apply_waiting_behind_an_erase_refuses_and_stores_no_cv(
    session: AsyncSession, company_with_user
):
    """A logged-in apply with a new CV reaches the profile lock while an admin
    erase holds it. After the erase commits it must refuse (the user is gone)
    before it uploads a file or writes a row, not fail later with a 500 and an
    orphaned file."""
    import asyncio
    from unittest.mock import MagicMock

    from rs_shared.services.admin.candidates import admin_tombstone_candidate
    from rs_shared.services.exceptions import CandidateNotFoundError
    from tests.conftest import TestSessionLocal, wait_for_lock_waiter

    job = await _make_published_job(session, company_with_user)
    user, profile = await _candidate_with_cv(session, "resumes/old.pdf")
    profile_id, job_id = profile.id, job.id

    storage = MagicMock()
    storage.delete_file = AsyncMock(return_value=True)
    upload = AsyncMock(return_value=("resumes/new.pdf", "h"))

    async def apply() -> None:
        async with TestSessionLocal() as s, transactional(s):
            # The request's dependency loaded the user before the erase.
            stale_user = await s.get(User, user.id)
            await create_candidate_profile(
                candidate_data=_default_candidate(email="locked.cv@example.com"),
                job_id=job_id,
                resume_file=_PDF_BYTES,
                resume_filename="cv.pdf",
                session=s,
                candidate_user=stale_user,
            )

    with patch(
        "rs_shared.services.public.applications.validate_and_upload_resume", upload
    ):
        async with TestSessionLocal() as admin, transactional(admin):
            await admin_tombstone_candidate(profile_id, admin, storage=storage)
            applying = asyncio.create_task(apply())
            await wait_for_lock_waiter()
        with pytest.raises(CandidateNotFoundError):
            await asyncio.wait_for(applying, 10)

    upload.assert_not_called()
    async with TestSessionLocal() as s:
        rows = (
            (
                await s.execute(
                    select(Application).where(Application.candidate_id == profile_id)  # pyright: ignore[reportArgumentType]
                )
            )
            .scalars()
            .all()
        )
        assert rows == []
