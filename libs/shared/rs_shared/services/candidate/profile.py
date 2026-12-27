"""Candidate self-service profile + resume operations.

Single-row primitives for the authenticated candidate's own profile:
identity-field patches, resume replace (with storage cleanup of the
previous file), and resume removal. All callers must come through
``get_current_candidate`` — there's no admin override path here; admin
candidate edits live in ``src/services/admin/candidates.py``.
"""

from __future__ import annotations

import logging

from sqlalchemy.ext.asyncio import AsyncSession

from rs_shared.core.infrastructure.storage_helpers import delete_file_best_effort
from rs_shared.core.infrastructure.transactions import defer_after_commit
from rs_shared.core.services.file_validation import clean_display_filename
from rs_shared.core.services.storage import StorageProvider
from rs_shared.models import CandidateProfile
from rs_shared.schemas import CandidateMeUpdate
from rs_shared.services.exceptions import CandidateNotFoundError
from rs_shared.services.utils.audit import fields_detail, record_audit_event
from rs_shared.services.utils.candidate_profiles import (
    clear_derived_resume_data,
    lock_candidate_profile,
)
from rs_shared.services.utils.resume_upload import (
    discard_resume_file,
    validate_and_upload_resume,
)

logger = logging.getLogger(__name__)


_PATCHABLE_FIELDS = ("full_name", "phone", "linkedin_url", "resume_filename")


async def apply_identity_patch(
    profile: CandidateProfile,
    patch: CandidateMeUpdate,
    session: AsyncSession,
    *,
    actor_user_id: int | None = None,
    ip_address: str | None = None,
) -> None:
    """Apply only the fields the candidate is allowed to change on themselves.

    Partial-update semantics: omitted keys leave the existing value alone.
    Email is NOT in the schema — the router rejects
    requests that try to include it.

    ``resume_filename`` is special: the candidate can rename the label
    but cannot change the file's extension (it must keep matching the
    bytes on disk under ``resume_path``). The extension is locked to
    the stored file's; raises ValueError on mismatch.
    """
    data = patch.model_dump(exclude_unset=True)
    before = {f: getattr(profile, f) for f in _PATCHABLE_FIELDS}
    if "full_name" in data and data["full_name"] is not None:
        profile.full_name = data["full_name"]
    # phone and linkedin_url are nullable on the model — explicit-null on the
    # patch clears the column (omitting the key leaves it alone).
    if "phone" in data:
        profile.phone = data["phone"]
    if "linkedin_url" in data:
        profile.linkedin_url = data["linkedin_url"]
    if "resume_filename" in data:
        profile.resume_filename = _resolve_renamed_filename(
            profile=profile, requested=data["resume_filename"]
        )
    # Compared after applying, so the normalised values (e.g. a renamed label)
    # decide what changed. Names only: the values are personal data.
    changed = sorted(f for f in _PATCHABLE_FIELDS if getattr(profile, f) != before[f])
    if changed:
        await record_audit_event(
            session,
            actor_user_id=actor_user_id,
            action="candidate.profile_update",
            target_type="CandidateProfile",
            target_id=profile.id,  # pyright: ignore[reportArgumentType]
            detail=fields_detail(changed),
            ip_address=ip_address,
        )
    await session.flush()
    await session.refresh(profile)


def _resolve_renamed_filename(
    *, profile: CandidateProfile, requested: str | None
) -> str | None:
    """Validate a resume-filename rename request.

    * Explicit null → clears the label (the file is still on disk).
    * No stored resume → reject; nothing to label.
    * Extension mismatch → reject; the bytes on disk have a fixed
      content type so the label's extension must match.
    """
    if requested is None:
        return None
    if not profile.resume_path:
        # Defensive: the UI shouldn't expose rename when there's no
        # resume, but reject loudly if it tries anyway.
        raise ValueError("Cannot set resume_filename without a stored resume")
    locked_ext = _extension_of(profile.resume_filename or profile.resume_path)
    new_ext = _extension_of(requested)
    if locked_ext.lower() != new_ext.lower():
        raise ValueError(
            "Resume filename extension is locked to the stored file"
            f" (expected .{locked_ext}, got .{new_ext})"
        )
    return requested


def _extension_of(name: str) -> str:
    """Bare extension (no dot) — empty string when none."""
    if "." not in name:
        return ""
    return name.rsplit(".", 1)[-1]


async def replace_resume(
    profile: CandidateProfile,
    content: bytes,
    filename: str,
    storage: StorageProvider,
    session: AsyncSession,
    *,
    actor_user_id: int | None = None,
    ip_address: str | None = None,
) -> str:
    """Replace the candidate's profile-level resume, deleting the prior file.

    Returns the new storage key. The Application snapshots are
    independent and not touched by this operation.

    Raises ``CandidateNotFoundError`` when the profile was erased while the
    upload waited for its lock (the uploaded file is deleted).

    Raises ``ValueError`` on validation failure (extension, magic bytes,
    size). The previous file is removed best-effort AFTER the new upload
    succeeds so a failed upload doesn't leave the candidate with no resume.
    """
    new_key, new_hash = await validate_and_upload_resume(content, filename, storage)

    # Re-read under the lock: an admin replace may have moved the CV since the
    # request loaded the profile (see ``lock_candidate_profile``).
    locked = await lock_candidate_profile(session, profile_id=profile.id)
    if locked is None or locked.deleted_at is not None:
        # An erase (the candidate's, the admin's or the purge's) committed while
        # this waited: don't attach a CV to what it removed. The new file is
        # referenced by no row, so it is deleted at once.
        await delete_file_best_effort(
            storage, new_key, logger, context="replace_resume on an erased profile"
        )
        raise CandidateNotFoundError("Candidate not found")
    old_key = profile.resume_path
    profile.resume_path = new_key
    # The candidate's own filename is the display label, cleaned (no bidi
    # overrides or control characters) and capped, so a 250-char name still
    # uploads. They can rename it later via PATCH (extension locked).
    profile.resume_filename = clean_display_filename(filename)
    profile.resume_hash = new_hash
    # What was derived from the old CV goes with it: the summary is a reading
    # aid for the CV on file (privacy policy section 5), so none is shown until
    # match_candidate_task summarizes the new one. That also covers a new CV
    # that yields no text, or a summary that fails to generate.
    clear_derived_resume_data(profile)

    if old_key and old_key != new_key:
        # Best-effort and after commit: a stale file is preferable to blocking
        # the update on a storage outage, and to a rolled-back row that still
        # points at a file already deleted. Kept while an application's
        # snapshot still points at it (a first application shares the file).
        await discard_resume_file(
            old_key, storage, session, logger=logger, context="replace_resume"
        )

    await record_audit_event(
        session,
        actor_user_id=actor_user_id,
        action="candidate.resume_replace",
        target_type="CandidateProfile",
        target_id=profile.id,  # pyright: ignore[reportArgumentType]
        ip_address=ip_address,
    )
    await session.flush()
    await session.refresh(profile)
    # Re-extract and re-summarize the new resume, but only after the row is
    # committed (the worker reads it in a fresh session).
    from rs_shared.core.tasks import enqueue_match_candidate_task

    candidate_id = profile.id
    if candidate_id is not None:
        defer_after_commit(lambda: enqueue_match_candidate_task(candidate_id))
    return new_key


async def remove_resume(
    profile: CandidateProfile,
    storage: StorageProvider,
    session: AsyncSession,
    *,
    actor_user_id: int | None = None,
    ip_address: str | None = None,
) -> None:
    """Idempotent resume removal: delete the file (best-effort) + null the path.

    No-op when there is no resume on file. Application snapshots are untouched.
    Also clears the display label so a fresh upload starts clean.
    """
    await lock_candidate_profile(session, profile_id=profile.id)
    old_key = profile.resume_path
    profile.resume_path = None
    profile.resume_filename = None
    profile.resume_hash = None
    clear_derived_resume_data(profile)
    if old_key:
        # After commit, so a rollback never leaves the row pointing at a
        # deleted file; and kept while an application's snapshot still uses
        # it, so the snapshots really are untouched.
        await discard_resume_file(
            old_key, storage, session, logger=logger, context="remove_resume"
        )
        await record_audit_event(
            session,
            actor_user_id=actor_user_id,
            action="candidate.resume_remove",
            target_type="CandidateProfile",
            target_id=profile.id,  # pyright: ignore[reportArgumentType]
            ip_address=ip_address,
        )
    await session.flush()
    await session.refresh(profile)
