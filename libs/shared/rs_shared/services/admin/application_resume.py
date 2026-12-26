"""An admin replaces the CV on an application (job page).

Candidates write in when the CV they sent was broken; re-applying only hits
the duplicate-application 409. The CV sent with an application is its own
snapshot (``Application.resume_path``); the profile keeps the candidate's
latest CV. A first application stores one file under both, so:

- the application's snapshot is always replaced (it is what this job got);
- the profile follows when it pointed at the same file (or had none), with
  the text and summary derived from the old CV cleared and the new one queued
  for extraction. A profile holding a different, newer CV is left alone.

The old file is deleted after commit, only when nothing references it any
more (another application may share the snapshot).
"""

import logging

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from rs_shared.core.infrastructure.database_helpers import get_by_id_or_raise
from rs_shared.core.infrastructure.storage_helpers import delete_file_best_effort
from rs_shared.core.infrastructure.transactions import defer_after_commit
from rs_shared.core.services.storage import StorageProvider
from rs_shared.enums import ApplicationStatus
from rs_shared.models import Application, CandidateProfile
from rs_shared.schemas import ApplicationWithDetails
from rs_shared.services.admin.applications import get_application
from rs_shared.services.exceptions import (
    ApplicationNotEditableError,
    ApplicationNotFoundError,
)
from rs_shared.services.utils.audit import record_audit_event
from rs_shared.services.utils.candidate_profiles import clear_derived_resume_data
from rs_shared.services.utils.resume_upload import validate_and_upload_resume

logger = logging.getLogger(__name__)


async def replace_application_resume(
    application_id: int,
    content: bytes,
    filename: str,
    storage: StorageProvider,
    session: AsyncSession,
    *,
    actor_user_id: int | None = None,
    ip_address: str | None = None,
) -> ApplicationWithDetails:
    """Replace the application's CV (and the profile's, when it is the same file).

    Raises:
        ApplicationNotFoundError: no such application.
        ApplicationNotEditableError: withdrawn, or the candidate was deleted.
        ValueError: the file fails validation (type, size, magic bytes).
    """
    app = await get_by_id_or_raise(
        session,
        Application,
        application_id,
        lambda pk: ApplicationNotFoundError(f"Application with ID {pk} not found"),
        options=[selectinload(Application.candidate)],  # pyright: ignore[reportArgumentType]
    )
    profile = app.candidate
    if app.status == ApplicationStatus.WITHDRAWN or profile.deleted_at is not None:
        raise ApplicationNotEditableError("Application CV cannot be replaced")

    new_key, new_hash = await validate_and_upload_resume(content, filename, storage)
    old_key = app.resume_path
    app.resume_path = new_key
    app.resume_filename = filename
    app.resume_hash = new_hash
    await record_audit_event(
        session,
        actor_user_id=actor_user_id,
        action="application.resume_replace",
        target_type="Application",
        target_id=application_id,
        ip_address=ip_address,
    )

    profile_follows = profile.resume_path is None or profile.resume_path == old_key
    if profile_follows:
        profile.resume_path = new_key
        profile.resume_filename = filename
        profile.resume_hash = new_hash
        clear_derived_resume_data(profile)
        await record_audit_event(
            session,
            actor_user_id=actor_user_id,
            action="candidate.resume_replace",
            target_type="CandidateProfile",
            target_id=profile.id,  # pyright: ignore[reportArgumentType]
            ip_address=ip_address,
        )
    await session.flush()

    if profile_follows and profile.id is not None:
        from rs_shared.core.tasks import enqueue_match_candidate_task

        candidate_id = profile.id
        defer_after_commit(lambda: enqueue_match_candidate_task(candidate_id))
    if old_key and old_key != new_key and not await _still_referenced(old_key, session):
        stale_key = old_key
        defer_after_commit(
            lambda: delete_file_best_effort(
                storage, stale_key, logger, context="admin replaced application CV"
            )
        )

    session.expire(app)
    return await get_application(application_id, session)


async def _still_referenced(key: str, session: AsyncSession) -> bool:
    """Whether any application or profile still points at this file."""
    apps = await session.scalar(
        select(func.count()).where(Application.resume_path == key)  # pyright: ignore[reportArgumentType]
    )
    profiles = await session.scalar(
        select(func.count()).where(CandidateProfile.resume_path == key)  # pyright: ignore[reportArgumentType]
    )
    return bool(apps) or bool(profiles)
