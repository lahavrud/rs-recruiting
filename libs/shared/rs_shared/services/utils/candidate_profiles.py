"""Candidate-profile primitives: lookup + partial update.

These operate on a single ``CandidateProfile`` row and are shared by the apply
flow (public + candidate) — nothing here is company-specific. They live in the
kernel so no actor domain has to import another to reach them (see the
``independence`` import-linter contract). The heavy apply-flow logic (file
validation, upload, dup detection, email side effects) stays in the public/
candidate services.
"""

from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from rs_shared.models import CandidateProfile
from rs_shared.schemas import CandidateProfileCreate


def scrub_candidate_pii(profile: CandidateProfile) -> None:
    """NULL all PII fields on a CandidateProfile and set deleted_at.

    Called by both the self-service (``candidate``) and admin-tombstone
    (``admin``) deletion paths, so that adding a new PII field only requires
    a single-location change here. Lives in the kernel so neither domain has
    to import the other to reach it (see the ``independence`` contract).
    """
    profile.deleted_at = datetime.now(timezone.utc)
    profile.full_name = "[מחוק]"
    profile.email = f"deleted-{profile.id}@deleted"
    profile.phone = None
    profile.resume_path = None
    profile.resume_filename = None
    profile.resume_hash = None
    profile.parsed_text = None
    profile.resume_summary = None
    profile.embedding = None
    profile.linkedin_url = None
    profile.consent_ip = None
    profile.consent_user_agent = None


def clear_derived_resume_data(profile: CandidateProfile) -> None:
    """Drop what was derived from the CV on file: its text, its summary, and
    any embedding left from the retired matching (dropped in a later
    migration). Called whenever a profile's CV is replaced, so a summary never
    outlives its CV; ``match_candidate_task`` derives them again from the new
    file. Shared by the candidate's own replace and the admin's."""
    profile.parsed_text = None
    profile.resume_summary = None
    profile.embedding = None


async def find_candidate_by_email(
    email: str,
    session: AsyncSession,
) -> CandidateProfile | None:
    """The apply flow's dedup key: a guest applying without an account is
    matched to their existing `CandidateProfile` by email rather than by
    `user_id`, since an unauthenticated submitter has no user row to match
    against yet.
    """
    result = await session.execute(
        select(CandidateProfile).where(  # pyright: ignore[reportArgumentType]
            CandidateProfile.email == email
        )
    )
    return result.scalar_one_or_none()


async def update_candidate_profile(
    candidate: CandidateProfile,
    candidate_data: CandidateProfileCreate,
    resume_path: str | None = None,
    resume_filename: str | None = None,
    resume_hash: str | None = None,
    session: AsyncSession | None = None,
) -> CandidateProfile:
    """Update an existing candidate profile with new information.

    Only for a caller who has proven they own the profile (a logged-in
    candidate). Guest applies must never call this on a profile matched by
    email — see ``upsert_candidate_and_application``.

    Update strategy:
    - Always update: full_name (may have changed), phone (kept in sync with
      whatever the candidate submitted on the apply form so the next
      autofill is accurate).
    - Update if None on profile: linkedin_url, resume_path (don't blow away
      a richer profile value with a sparser apply-form submission).
      resume_filename and resume_hash are always updated as a unit with
      resume_path so they stay in sync.
    - Never overwrite: email, created_at.
    """
    if session is None:
        raise ValueError("Database session is required")

    candidate.full_name = candidate_data.full_name
    candidate.phone = candidate_data.phone

    if candidate.linkedin_url is None and candidate_data.linkedin_url is not None:
        candidate.linkedin_url = candidate_data.linkedin_url
    if candidate.resume_path is None and resume_path is not None:
        candidate.resume_path = resume_path
        candidate.resume_filename = resume_filename
        candidate.resume_hash = resume_hash

    return candidate
