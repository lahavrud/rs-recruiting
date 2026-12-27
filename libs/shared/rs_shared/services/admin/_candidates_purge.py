"""Retention-purge logic for candidate data.

Split out of candidates.py to satisfy the 300-line file cap.
Exercised end-to-end via tests/services/admin/test_candidates.py.
"""

import logging
from datetime import datetime, timedelta, timezone

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from rs_shared.core.services.storage import get_storage_provider
from rs_shared.enums import (
    ACTIVE_APPLICATION_STATUSES,
    ApplicationStatus,
    JobStatus,
)
from rs_shared.models import Application, CandidateProfile, Job, User
from rs_shared.services.utils.audit import record_audit_event
from rs_shared.services.utils.candidate_profiles import lock_candidate_profile
from rs_shared.services.utils.resume_upload import (
    candidate_resume_keys,
    discard_resume_files,
)

CANDIDATE_RETENTION_DAYS = 365  # 12 months per privacy policy

_logger = logging.getLogger(__name__)


async def purge_expired_candidates(session: AsyncSession) -> int:
    """Delete candidates whose data is past the 12-month retention window.

    A candidate is purged only when *every* one of their applications meets
    all four conditions:

    - linked Job is CLOSED
    - linked Job.closed_at is more than ``CANDIDATE_RETENTION_DAYS`` ago
    - the application's own status is not HIRED
    - the application's own status is not ``is_active``

    The active check is deliberately stated on the application rather than
    inferred from the job. It used to be implicit — an active application was
    assumed to imply a job that is not closed — so an application left in
    flight on a long-closed job silently failed to preserve its candidate, and
    the candidate was purged while the admin pipeline still showed the
    application as live work.

    The window is measured from ``Job.closed_at``, not ``Job.updated_at``:
    ``updated_at`` moves on every edit, so touching a long-closed job used to
    restart the retention clock for everyone who had applied to it. A CLOSED
    job with a NULL ``closed_at`` preserves rather than purges — it should not
    occur (the migration backfills, and every close path stamps it), so it
    means the anchor is unknown, and over-retaining is the safe reading.

    A candidate with even one application that is still active, recently
    closed, or HIRED is preserved — companies may still need that data for
    payroll / dispute resolution. New candidates with no applications at
    all are also preserved (no expiry has started).

    Every CV file the candidate held (the profile's and each application's)
    is deleted from storage after commit, best-effort, unless another row
    still uses it; storage failures are logged and ignored so a partial S3
    outage cannot block compliance deletions.

    Each purged candidate's backing User (if any) is deleted too, so the
    purge never leaves an orphaned candidate-role account behind.

    Returns the number of candidates purged.
    """
    cutoff = datetime.now(timezone.utc) - timedelta(days=CANDIDATE_RETENTION_DAYS)

    # The job's retention window has run out. Stated positively and once: only
    # a CLOSED job with a known anchor older than the cutoff can expire, so a
    # NULL anchor simply fails this test rather than needing its own clause.
    job_window_expired = (
        (Job.status == JobStatus.CLOSED)
        & (Job.closed_at.is_not(None))
        & (Job.closed_at < cutoff)
    )

    preserves = (
        ~job_window_expired
        | (Application.status == ApplicationStatus.HIRED)
        | (Application.status.in_(ACTIVE_APPLICATION_STATUSES))  # type: ignore[arg-type]
    )
    preserved_apps = select(Application.candidate_id).join(
        Job,
        Job.id == Application.job_id,  # pyright: ignore[reportArgumentType]
    )
    preserved_ids_subq = preserved_apps.where(preserves).subquery()

    # Eligible: candidates with at least one application AND zero
    # preserve-flagging applications. Tombstoned profiles are excluded —
    # their Application rows must survive for recruiting-history purposes.
    eligible_query = (
        select(CandidateProfile)
        .join(Application, Application.candidate_id == CandidateProfile.id)  # pyright: ignore[reportArgumentType]
        .where(
            CandidateProfile.id.notin_(select(preserved_ids_subq)),  # pyright: ignore[attr-defined]
            CandidateProfile.deleted_at.is_(None),
        )
        .distinct()
        # One lock order for any two purges (SQS can deliver the task twice).
        .order_by(CandidateProfile.id)
    )

    candidates = list((await session.execute(eligible_query)).scalars().all())

    storage = get_storage_provider()
    purged = 0
    for candidate in candidates:
        candidate_id = candidate.id
        # The profile's lock first, like every CV flow (``lock_candidate_profile``):
        # a CV upload in flight commits before the keys below are read, so no
        # file is left behind. Then re-checked under it: an apply that got there
        # first gave the candidate an active application, which preserves them,
        # and an erase that got there first already removed what was theirs.
        locked = await lock_candidate_profile(session, profile_id=candidate_id)
        if locked is None or locked.deleted_at is not None:
            continue
        still_preserved = await session.execute(
            preserved_apps.where(
                Application.candidate_id == candidate_id,  # pyright: ignore[reportArgumentType]
                preserves,
            ).limit(1)
        )
        if still_preserved.first() is not None:
            continue
        resume_keys = await candidate_resume_keys(
            candidate_id,  # type: ignore[arg-type]  # model id is int | None pre-flush; always set once persisted
            candidate.resume_path,
            session,
        )
        await session.execute(
            delete(Application).where(Application.candidate_id == candidate.id)  # pyright: ignore[reportArgumentType]
        )
        user_id = candidate.user_id
        await session.delete(candidate)
        # Also remove the backing User so no orphaned candidate-role account
        # survives the purge (it would still authenticate but 404 everywhere and
        # keep the email "taken"). The User's auth/token rows DB-cascade.
        if user_id is not None:
            user = await session.get(User, user_id)
            if user is not None:
                await session.delete(user)
        await session.flush()
        await discard_resume_files(
            resume_keys, storage, session, logger=_logger, context="retention purge"
        )
        # Audit trail: candidate id only (no PII) — needed to prove the
        # 12-month deletion to a privacy auditor.
        _logger.info("retention.purge candidate_id=%d", candidate_id)
        await record_audit_event(
            session,
            actor_user_id=None,
            action="candidate.purge",
            target_type="CandidateProfile",
            target_id=candidate_id,
        )
        purged += 1

    await session.flush()
    if purged:
        _logger.info("purge_expired_candidates: removed %d candidates", purged)
    return purged
