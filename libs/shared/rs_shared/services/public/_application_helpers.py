"""Helpers for the public apply-to-job flow.

Carved out of ``applications.py`` to keep the main module under the
``src/services`` 300-line cap. What lives here:

* ``get_published_job`` — the job lookup, refusing anything not published.
* ``find_apply_target`` — the apply's pre-checks (email taken, duplicate
  apply via ``check_no_blocking_application``), run before the CV upload so a
  rejected apply stores nothing; returns the matching profile, if any.
* ``upsert_candidate_and_application`` — the find-or-create profile +
  Application row pair, with consent-write and resume-snapshot semantics.
* ``send_application_emails`` — the candidate-confirmation email. (Admins
  are no longer emailed per application; they get the daily digest from
  ``services/admin/application_digest.py``, #1159.) Call it **inside** the
  apply transaction, never from a ``defer_after_commit`` hook: it queues via
  ``queue_email``, which writes an outbox row on the caller's session, and a
  hook runs after that session has
  already committed — the row would land in a transaction nobody commits and
  the email would be silently dropped.

Resume validation/upload (``validate_and_upload_resume``) and the candidate-
profile lookup/update primitives live in the kernel (``services/utils``) so both
the public and candidate apply flows share them without a cross-domain import.
"""

import logging
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from rs_shared.core.tasks import queue_email
from rs_shared.enums import ApplicationStatus, JobStatus, UserRole
from rs_shared.models import Application, CandidateProfile, Job, User
from rs_shared.schemas import CandidateProfileCreate
from rs_shared.services.exceptions import (
    ApplicationAlreadyEditableError,
    ApplicationAlreadyLockedError,
    EmailAlreadyExistsError,
    JobNotFoundError,
)
from rs_shared.services.utils.audit import record_audit_event
from rs_shared.services.utils.candidate_profiles import (
    find_candidate_by_email,
    update_candidate_profile,
)
from rs_shared.services.utils.legal import (
    CURRENT_PRIVACY_POLICY_VERSION,
    CURRENT_TERMS_OF_SERVICE_VERSION,
)
from rs_shared.templates.email import build_application_received_email

logger = logging.getLogger(__name__)

# Guest apply is unauthenticated and the confirmation goes to whatever address
# was typed, so cap how many confirmations one address can receive per day.
# The application itself is always recorded; only the email is skipped.
_CONFIRMATIONS_PER_ADDRESS_PER_DAY = 5
_CONFIRMATION_WINDOW = timedelta(hours=24)


async def _recent_application_count(session: AsyncSession, candidate_id: int) -> int:
    """Applications on this profile in the last 24h (incl. the one just added)."""
    since = datetime.now(timezone.utc) - _CONFIRMATION_WINDOW
    result = await session.execute(
        select(func.count())
        .select_from(Application)
        .where(
            Application.candidate_id == candidate_id,  # pyright: ignore[reportArgumentType]
            Application.created_at > since,  # pyright: ignore[reportArgumentType]
        )
    )
    return result.scalar_one()


async def check_no_blocking_application(
    session: AsyncSession, job_id: int, candidate_id: int
) -> None:
    """Reject re-apply when a non-WITHDRAWN application already exists."""
    result = await session.execute(
        select(Application).where(  # pyright: ignore[reportArgumentType]
            Application.job_id == job_id,
            Application.candidate_id == candidate_id,
            Application.status != ApplicationStatus.WITHDRAWN,
        )
    )
    existing = result.scalar_one_or_none()
    if existing is None:
        return
    if existing.status == ApplicationStatus.PENDING_ADMIN_REVIEW:
        assert existing.id is not None
        raise ApplicationAlreadyEditableError(application_id=existing.id)
    raise ApplicationAlreadyLockedError(
        f"Application {existing.id} is no longer editable"
    )


@dataclass
class CandidateApplicationPayload:
    """Consent metadata + resume snapshot fields for an apply submission.

    Grouped separately from `session`/`candidate_data`/`job_id` (the "what
    and where" of the upsert) since these fields are either consent-write
    inputs (timestamp is derived internally, but IP/UA + skip-flag travel
    together) or the per-Application resume snapshot, plus the optional
    authenticated user that toggles the skip-consent-write behavior.
    """

    resume_path: str | None = None
    consent_ip: str | None = None
    consent_ua: str | None = None
    service_concept: str | None = None
    salary_expectations: str | None = None
    strength: str | None = None
    growth_area: str | None = None
    skip_consent_write: bool = False
    candidate_user: User | None = None
    resume_filename: str | None = None
    resume_hash: str | None = None
    # What ``find_apply_target`` returned for this request: the profile the
    # application attaches to, its pre-checks already passed.
    existing_profile: CandidateProfile | None = None


async def get_published_job(session: AsyncSession, job_id: int) -> Job:
    """Look up a job, restricting apply to PUBLISHED jobs only.

    PENDING_APPROVAL / CLOSED / REJECTED rows are not visible on the public
    job board but a candidate who has a stale link, brute-forces sequential
    IDs, or replays an old URL must not be able to slip an application past
    them. Pending / closed / rejected rows behave identically to "not found"
    from the public surface; we collapse them all into JobNotFoundError so
    the response is opaque about why the apply was rejected.
    """
    job_row = await session.execute(
        select(Job)
        .options(selectinload(Job.company))
        .where(
            Job.id == job_id,  # pyright: ignore[reportArgumentType]
            Job.status == JobStatus.PUBLISHED,
        )
    )
    job = job_row.scalar_one_or_none()
    if not job:
        raise JobNotFoundError(f"Job with ID {job_id} not found or not published")
    return job


async def find_apply_target(
    session: AsyncSession,
    candidate_data: CandidateProfileCreate,
    job_id: int,
    candidate_user: User | None,
) -> CandidateProfile | None:
    """Run the apply's pre-checks and return the profile it attaches to, if any.

    Raises ``EmailAlreadyExistsError`` (a guest using an active candidate's
    address) or the ``check_no_blocking_application`` errors. Writes nothing:
    call it before the CV upload and before any profile mutation, so a 409
    neither stores a file nor leaves the profile half-updated.
    """
    if candidate_user is None:
        user_result = await session.execute(
            select(User).where(User.email == candidate_data.email)  # type: ignore[arg-type]  # SQLAlchemy column comparison; stubs incomplete
        )
        matching_user = user_result.scalar_one_or_none()
        if (
            matching_user is not None
            and matching_user.is_active
            and matching_user.role == UserRole.CANDIDATE
        ):
            raise EmailAlreadyExistsError(candidate_data.email)

    # A logged-in candidate's own profile wins over a case variant of it.
    existing = await find_candidate_by_email(
        email=candidate_data.email,
        session=session,
        user_id=candidate_user.id if candidate_user else None,
    )
    if existing is None or existing.id is None:
        return None
    await check_no_blocking_application(session, job_id, existing.id)
    return existing


async def upsert_candidate_and_application(
    session: AsyncSession,
    candidate_data: CandidateProfileCreate,
    job_id: int,
    payload: CandidateApplicationPayload,
) -> CandidateProfile:
    """Find-or-create the candidate profile and create the Application row.

    Run ``find_apply_target`` first (same transaction) and pass its result as
    ``payload.existing_profile``.

    A guest (no ``candidate_user``) whose email matches an existing profile
    gets the new Application attached to that profile, but the profile itself
    is left untouched: nothing proves the submitter owns the address, so an
    unauthenticated request must not rewrite someone's name, phone or consent
    record. The application keeps its own resume snapshot, and the guest's
    consent for this submission is recorded in the audit log by the caller.
    Only a logged-in candidate (their own profile) updates profile fields.
    """
    now = datetime.now(timezone.utc)
    existing = payload.existing_profile
    if existing is not None:
        candidate = existing
        if payload.candidate_user is not None:
            # Logged-in candidate: their own profile, so sync identity fields.
            # (Consent was captured at activation; skip_consent_write is set.)
            candidate = await update_candidate_profile(
                candidate=existing,
                candidate_data=candidate_data,
                resume_path=payload.resume_path,
                resume_filename=payload.resume_filename,
                resume_hash=payload.resume_hash,
                session=session,
            )
        await session.flush()
    else:
        candidate = CandidateProfile(
            full_name=candidate_data.full_name,
            email=candidate_data.email,
            phone=candidate_data.phone,
            resume_path=payload.resume_path,
            resume_filename=payload.resume_filename,
            resume_hash=payload.resume_hash,
            linkedin_url=candidate_data.linkedin_url,
            consent_given_at=None if payload.skip_consent_write else now,
            consent_policy_version=(
                None if payload.skip_consent_write else CURRENT_PRIVACY_POLICY_VERSION
            ),
            consent_ip=None if payload.skip_consent_write else payload.consent_ip,
            consent_user_agent=(
                None if payload.skip_consent_write else payload.consent_ua
            ),
            tos_accepted_at=None if payload.skip_consent_write else now,
            tos_version=(
                None if payload.skip_consent_write else CURRENT_TERMS_OF_SERVICE_VERSION
            ),
        )
        session.add(candidate)
        await session.flush()

    # Resume snapshot per Application — independent of profile's "latest"
    # resume; fixes a missing snapshot write that previously let a
    # candidate's profile resume change retroactively for past applications.
    application = Application(
        job_id=job_id,
        candidate_id=candidate.id,  # type: ignore[arg-type]  # model id is int | None pre-flush; always set once persisted
        status=ApplicationStatus.PENDING_ADMIN_REVIEW,
        service_concept=payload.service_concept,
        salary_expectations=payload.salary_expectations,
        strength=payload.strength,
        growth_area=payload.growth_area,
        resume_path=payload.resume_path,
        resume_filename=payload.resume_filename,
        resume_hash=payload.resume_hash,
    )
    session.add(application)
    await session.flush()
    await record_audit_event(
        session,
        actor_user_id=(
            payload.candidate_user.id if payload.candidate_user is not None else None
        ),
        action="application.create",
        target_type="Application",
        target_id=application.id,  # type: ignore[arg-type]  # set by the flush above
        detail=f"source=apply,job_id={job_id}",
        ip_address=payload.consent_ip,
    )
    return candidate


async def send_application_emails(
    candidate: CandidateProfile,
    job: Job,
    session: AsyncSession,
) -> None:
    """Enqueue the confirmation email to the candidate.

    The confirmation is skipped once the address has received
    ``_CONFIRMATIONS_PER_ADDRESS_PER_DAY`` in the window, so the public form
    can't be used to flood someone's inbox. Admins are not emailed here: every
    application, suppressed confirmation or not, appears in the next daily
    digest (``services/admin/application_digest.py``).
    """
    assert candidate.id is not None
    if (
        await _recent_application_count(session, candidate.id)
        > _CONFIRMATIONS_PER_ADDRESS_PER_DAY
    ):
        logger.warning(
            "apply_confirmation_suppressed",
            extra={"candidate_id": candidate.id, "job_id": job.id},
        )
    else:
        await _queue_candidate_confirmation(session, candidate, job)


async def _queue_candidate_confirmation(
    session: AsyncSession, candidate: CandidateProfile, job: Job
) -> None:
    await queue_email(
        session,
        to=candidate.email,
        **build_application_received_email(
            candidate_name=candidate.full_name,
            job_title=job.title,
        ).as_message(),
    )
