"""Unit tests for services/utils/candidate_profiles.py — lookup + update primitives."""

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from rs_shared.models import CandidateProfile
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
