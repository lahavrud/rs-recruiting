"""Candidate-profile primitives: lookup + partial update.

These operate on a single ``CandidateProfile`` row and are shared by the apply
flow (public + candidate) — nothing here is company-specific. They live in the
kernel so no actor domain has to import another to reach them (see the
``independence`` import-linter contract). The heavy apply-flow logic (file
validation, upload, dup detection, email side effects) stays in the public/
candidate services.
"""

import logging
from datetime import datetime, timezone

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from rs_shared.models import Application, CandidateProfile, User
from rs_shared.schemas import CandidateProfileCreate
from rs_shared.services.exceptions import CandidateNotFoundError

logger = logging.getLogger(__name__)


async def lock_candidate_profile(
    session: AsyncSession,
    *,
    profile_id: int | None = None,
    user_id: int | None = None,
    refuse_erased: bool = False,
) -> CandidateProfile | None:
    """``SELECT … FOR UPDATE`` the candidate's profile, re-read from the row.

    Every flow that points a row at a CV file or releases one takes this lock
    first, then touches applications: apply (whose fallback CV is the
    profile's), the profile's own upload and removal, the application edit,
    the admin replace, the candidate's missing-CV upload, and the three
    deletions (the candidate's own, the admin erase, the retention purge),
    which read the CV keys to delete only once they hold it. Without it an
    admin replace could delete a file an apply in flight was about to point a
    new application at (``discard_resume_file`` counts only committed rows),
    or overwrite a profile CV the candidate uploaded meanwhile. Always the
    profile before any application row, so two flows never deadlock.

    ``populate_existing`` refreshes an instance already in the session, so a
    value read before the lock (the request's dependency loaded the profile)
    is never used after it. Returns None when there is no such profile.

    ``refuse_erased`` (with ``user_id``, for a flow that must not proceed on a
    candidate erased while it waited for this lock): raise
    ``CandidateNotFoundError`` for a tombstoned profile, or for a missing one
    whose user is gone too (an erase deletes the user and clears the link). A
    user with no linked profile yet (the apply links it by email) still gets
    None back.
    """
    if (profile_id is None) == (user_id is None):
        raise ValueError("pass exactly one of profile_id, user_id")
    column = CandidateProfile.id if profile_id is not None else CandidateProfile.user_id
    value = profile_id if profile_id is not None else user_id
    result = await session.execute(
        select(CandidateProfile)
        .where(column == value)  # pyright: ignore[reportArgumentType]
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    locked = result.scalar_one_or_none()
    if refuse_erased:
        await _refuse_if_erased(session, locked, user_id)
    return locked


async def _refuse_if_erased(
    session: AsyncSession, locked: CandidateProfile | None, user_id: int | None
) -> None:
    if locked is not None:
        erased = locked.deleted_at is not None
    else:
        erased = (
            await session.scalar(select(User.id).where(User.id == user_id))  # pyright: ignore[reportArgumentType]
            is None
        )
    if erased:
        raise CandidateNotFoundError("Candidate not found")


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
    *,
    user_id: int | None = None,
) -> CandidateProfile | None:
    """The profile for an address, ignoring case.

    The apply flow's dedup key (a guest has no user row to match by
    ``user_id``), the activation's link from a new account to the profile its
    earlier applications made, and the deletion request's lookup. Addresses
    are stored lowercased now, but older profiles kept the case they were
    typed in, while accounts were always lowercased: an exact match left
    those applications out of the account.

    Two older profiles can differ only by case: a guest profile in the typed
    case, and the lowercase one an earlier activation made for the account.
    They are not merged here. The one linked to ``user_id`` (the requesting
    account) wins; else one linked to any account, then one with
    applications, then the oldest. The choice is logged so the pairs can be
    found and merged by hand.
    """
    profiles = await find_case_variants(email, session)
    if len(profiles) <= 1:
        return profiles[0] if profiles else None
    chosen = await _pick_case_variant(profiles, session, user_id=user_id)
    logger.warning(
        "candidate_email_case_variants",
        extra={
            "profile_ids": [p.id for p in profiles],
            "chosen_profile_id": chosen.id,
        },
    )
    return chosen


async def find_case_variants(
    email: str, session: AsyncSession
) -> list[CandidateProfile]:
    """Every profile whose address equals ``email`` ignoring case, oldest
    first. Usually one; older data can hold a guest profile in the typed case
    beside the account's lowercase one."""
    return list(
        (
            await session.execute(
                select(CandidateProfile)
                .where(func.lower(CandidateProfile.email) == email.lower().strip())  # pyright: ignore[reportArgumentType]
                .order_by(CandidateProfile.id)  # pyright: ignore[reportArgumentType]
            )
        )
        .scalars()
        .all()
    )


async def _pick_case_variant(
    profiles: list[CandidateProfile],
    session: AsyncSession,
    *,
    user_id: int | None,
) -> CandidateProfile:
    """``profiles`` is ordered by id. See ``find_candidate_by_email``."""
    if user_id is not None:
        own = next((p for p in profiles if p.user_id == user_id), None)
        if own is not None:
            return own
    linked = next((p for p in profiles if p.user_id is not None), None)
    if linked is not None:
        return linked
    with_applications = set(
        (
            await session.execute(
                select(Application.candidate_id)
                .where(Application.candidate_id.in_([p.id for p in profiles]))  # pyright: ignore[reportAttributeAccessIssue]
                .distinct()
            )
        )
        .scalars()
        .all()
    )
    return next((p for p in profiles if p.id in with_applications), profiles[0])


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
