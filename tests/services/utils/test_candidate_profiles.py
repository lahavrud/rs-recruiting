"""Unit tests for services/utils/candidate_profiles.py — lookup + update primitives."""

import logging

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from rs_shared.enums import ApplicationStatus, UserRole
from rs_shared.models import Application, CandidateProfile, Job, User
from rs_shared.schemas import CandidateProfileCreate
from rs_shared.services.utils.candidate_profiles import (
    clear_derived_resume_data,
    find_candidate_by_email,
    scrub_candidate_pii,
    update_candidate_profile,
)


@pytest.mark.asyncio
async def test_find_candidate_by_email_exists(session: AsyncSession):
    candidate = CandidateProfile(
        full_name="John Doe",
        email="john@example.com",
        phone="050-000-0000",
    )
    session.add(candidate)
    await session.commit()
    await session.refresh(candidate)
    assert candidate.id is not None

    found = await find_candidate_by_email(email="john@example.com", session=session)

    assert found is not None
    assert found.id == candidate.id
    assert found.email == "john@example.com"


@pytest.mark.asyncio
async def test_find_candidate_by_email_not_exists(session: AsyncSession):
    found = await find_candidate_by_email(
        email="nonexistent@example.com", session=session
    )
    assert found is None


@pytest.mark.asyncio
async def test_update_candidate_profile_updates_full_name_and_fills_unset(
    session: AsyncSession,
):
    candidate = CandidateProfile(
        full_name="John Doe",
        email="john@example.com",
        phone="050-000-0000",
        linkedin_url=None,
    )
    session.add(candidate)
    await session.commit()
    await session.refresh(candidate)

    new_data = CandidateProfileCreate(
        full_name="John Smith",
        email="john@example.com",
        phone="050-123-4567",
        linkedin_url="https://linkedin.com/in/johndoe",
    )

    updated = await update_candidate_profile(
        candidate=candidate,
        candidate_data=new_data,
        session=session,
    )

    assert updated.full_name == "John Smith"
    # phone is now written through on apply-form updates so the autofill
    # value stays in sync with the most recent submission (Sprint 11 follow-up).
    assert updated.phone == "050-123-4567"
    assert updated.linkedin_url == "https://linkedin.com/in/johndoe"
    assert updated.email == "john@example.com"  # never changes


@pytest.mark.asyncio
async def test_update_candidate_profile_requires_session():
    candidate = CandidateProfile(
        full_name="John Doe",
        email="john@example.com",
        phone="050-000-0000",
    )
    data = CandidateProfileCreate(
        full_name="John Doe",
        email="john@example.com",
        phone="050-000-0000",
    )
    with pytest.raises(ValueError, match="Database session is required"):
        await update_candidate_profile(
            candidate=candidate,
            candidate_data=data,
            session=None,
        )


def test_clear_derived_resume_data_drops_text_summary_and_embedding():
    profile = CandidateProfile(
        full_name="Dana",
        email="dana@example.com",
        resume_path="resumes/a.pdf",
        parsed_text="text",
        resume_summary="summary",
    )
    clear_derived_resume_data(profile)
    assert profile.parsed_text is None
    assert profile.resume_summary is None
    assert profile.embedding is None
    assert profile.resume_path == "resumes/a.pdf"


def test_scrub_candidate_pii_drops_the_cvs_text_and_summary():
    """Both deletion paths (admin tombstone, self-service) scrub through here,
    so the CV-derived text and summary go with the CV."""
    profile = CandidateProfile(
        id=7,
        full_name="Dana",
        email="dana@example.com",
        resume_path="resumes/dana.pdf",
        parsed_text="cv text",
        resume_summary="סיכום קורות החיים",
    )

    scrub_candidate_pii(profile)

    assert profile.resume_path is None
    assert profile.parsed_text is None
    assert profile.resume_summary is None
    assert profile.embedding is None


@pytest.mark.asyncio
async def test_find_candidate_by_email_ignores_case(session: AsyncSession):
    profile = CandidateProfile(full_name="Dana", email="Dana.Levi@Example.com")
    session.add(profile)
    await session.flush()

    found = await find_candidate_by_email(" dana.levi@example.com", session)

    assert found is not None
    assert found.id == profile.id


@pytest.mark.asyncio
async def test_find_candidate_by_email_picks_the_case_variant_with_applications(
    session: AsyncSession, published_job: Job, caplog
):
    """Two older profiles that differ only by case are not merged: the one
    with applications is used, and the pair is logged."""
    older = CandidateProfile(full_name="Dana", email="Dana@example.com")
    newer = CandidateProfile(full_name="Dana", email="dana@example.com")
    session.add_all([older, newer])
    await session.flush()
    session.add(
        Application(
            job_id=published_job.id,
            candidate_id=newer.id,
            status=ApplicationStatus.PENDING_ADMIN_REVIEW,
        )
    )
    await session.flush()

    with caplog.at_level(logging.WARNING):
        found = await find_candidate_by_email("dana@example.com", session)

    assert found is not None
    assert found.id == newer.id
    assert "candidate_email_case_variants" in caplog.text


@pytest.mark.asyncio
async def test_find_candidate_by_email_falls_back_to_the_oldest_variant(
    session: AsyncSession,
):
    older = CandidateProfile(full_name="Dana", email="DANA@example.com")
    newer = CandidateProfile(full_name="Dana", email="dana@example.com")
    session.add(older)
    await session.flush()
    session.add(newer)
    await session.flush()

    found = await find_candidate_by_email("Dana@Example.com", session)

    assert found is not None
    assert found.id == older.id


def test_application_form_email_is_stored_lowercased():
    """Mirrors registration (``email.lower().strip()``)."""
    data = CandidateProfileCreate(
        full_name="Dana Levi", email=" Dana.Levi@Example.COM ", phone="0501234567"
    )
    assert data.email == "dana.levi@example.com"


async def _case_pair(
    session: AsyncSession, job: Job
) -> tuple[CandidateProfile, CandidateProfile]:
    """Main's leftover pair: an older guest profile in the typed case, with an
    application, and a lowercase profile that activation linked to the account."""
    guest = CandidateProfile(full_name="Dana", email="Dana.Two@Example.com")
    session.add(guest)
    await session.flush()
    session.add(
        Application(
            job_id=job.id,
            candidate_id=guest.id,
            status=ApplicationStatus.PENDING_ADMIN_REVIEW,
        )
    )
    user = User(
        email="dana.two@example.com",
        hashed_password="x",  # pragma: allowlist secret
        role=UserRole.CANDIDATE,
        is_active=True,
    )
    session.add(user)
    await session.flush()
    linked = CandidateProfile(
        full_name="Dana", email="dana.two@example.com", user_id=user.id
    )
    session.add(linked)
    await session.flush()
    return guest, linked


@pytest.mark.asyncio
async def test_find_candidate_by_email_prefers_the_requesting_users_profile(
    session: AsyncSession, published_job: Job
):
    guest, linked = await _case_pair(session, published_job)

    found = await find_candidate_by_email(
        "dana.two@example.com", session, user_id=linked.user_id
    )

    assert found is not None
    assert found.id == linked.id


@pytest.mark.asyncio
async def test_find_candidate_by_email_prefers_a_linked_profile_with_no_user_known(
    session: AsyncSession, published_job: Job
):
    """Without a user: linked first, even over the one with applications."""
    guest, linked = await _case_pair(session, published_job)

    found = await find_candidate_by_email("Dana.Two@example.com", session)

    assert found is not None
    assert found.id == linked.id
