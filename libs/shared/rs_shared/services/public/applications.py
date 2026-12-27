"""Application service layer: the public apply-to-job flow.

Separate from `candidates.py` (profile lookup + update primitives) so
that the heavyweight create-application code path — file validation,
storage upload, upsert, and email side effects — lives in a focused
module.
"""

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from rs_shared.core.infrastructure.transactions import defer_after_commit
from rs_shared.core.services.file_validation import clean_display_filename
from rs_shared.core.services.storage import get_storage_provider

# Re-export so existing tests that `@patch("rs_shared.services.public.applications.
# queue_email")` continue to work even though the email queueing happens
# in `_application_helpers`. See `tests/conftest.py::_EMAIL_TASK_TARGETS`.
from rs_shared.core.tasks import (
    enqueue_match_candidate_task,
    queue_email,  # noqa: F401
)
from rs_shared.enums import JobStatus
from rs_shared.models import CandidateProfile, Job, User
from rs_shared.schemas import CandidateProfileCreate, CandidateProfileRead
from rs_shared.services.exceptions import (
    CandidateNotFoundError,
    EmailAlreadyExistsError,
    JobNotFoundError,
)
from rs_shared.services.public._application_helpers import (
    CandidateApplicationPayload,
    send_application_emails,
    upsert_candidate_and_application,
)
from rs_shared.services.utils.audit import record_audit_event
from rs_shared.services.utils.candidate_profiles import lock_candidate_profile
from rs_shared.services.utils.candidate_provisioning import CandidateProvisioner
from rs_shared.services.utils.legal import (
    CURRENT_PRIVACY_POLICY_VERSION,
    CURRENT_TERMS_OF_SERVICE_VERSION,
)
from rs_shared.services.utils.resume_upload import validate_and_upload_resume


async def _get_published_job(session: AsyncSession, job_id: int) -> Job:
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


async def _resolve_resume(
    resume_file: bytes | None,
    resume_filename: str | None,
    fallback_resume_path: str | None,
    fallback_resume_filename: str | None,
    fallback_resume_hash: str | None,
) -> tuple[str | None, str | None, str | None]:
    """Resolve the (path, filename, hash) snapshot for the Application row.

    A new upload always wins; otherwise reuse the candidate's existing
    profile resume snapshot (already in storage, no upload needed). The
    Application row gets this path as its own snapshot so future
    profile-resume replacements don't retroactively change history.
    """
    if resume_file is not None and resume_filename is not None:
        try:
            resume_path, resume_hash = await validate_and_upload_resume(
                resume_file, resume_filename, get_storage_provider()
            )
        except Exception as e:
            raise ValueError(f"Failed to upload resume file: {e}") from e
        return resume_path, clean_display_filename(resume_filename), resume_hash
    if fallback_resume_path is not None:
        return fallback_resume_path, fallback_resume_filename, fallback_resume_hash
    return None, resume_filename, None


async def _apply_as_anonymous(
    session: AsyncSession,
    candidate_data: CandidateProfileCreate,
    job_id: int,
    payload: CandidateApplicationPayload,
) -> CandidateProfile:
    """Anonymous apply (no user, no claim password) — existing behavior.

    Writes per-application consent and audits it; no User is created.
    """
    candidate = await upsert_candidate_and_application(
        session, candidate_data, job_id, payload
    )
    await session.flush()
    await session.refresh(candidate)

    await record_audit_event(
        session,
        actor_user_id=None,
        action="candidate.consent",
        target_type="CandidateProfile",
        target_id=candidate.id,  # type: ignore[arg-type]  # model id is int | None pre-flush; always set once persisted
        detail=f"policy_version={CURRENT_PRIVACY_POLICY_VERSION}",
        ip_address=payload.consent_ip,
    )
    await record_audit_event(
        session,
        actor_user_id=None,
        action="candidate.terms_accept",
        target_type="CandidateProfile",
        target_id=candidate.id,  # type: ignore[arg-type]  # model id is int | None pre-flush; always set once persisted
        detail=f"terms_version={CURRENT_TERMS_OF_SERVICE_VERSION}",
        ip_address=payload.consent_ip,
    )
    return candidate


async def _apply_as_claim(
    session: AsyncSession,
    candidate_data: CandidateProfileCreate,
    job_id: int,
    payload: CandidateApplicationPayload,
    claim_password: str,
    provisioner: CandidateProvisioner,
) -> CandidateProfile:
    """Anonymous claim (no user, password supplied).

    Same consent write/audit as the anonymous flow, plus minting a candidate
    User + activation token via the injected ``provisioner`` (the ``auth``
    domain's ``register_candidate``, wired in at the composition root so this
    flow doesn't import ``auth``). The User starts ``is_active=False``; the
    candidate's ``CandidateProfile.user_id`` stays NULL until activation links
    them. If the email belongs to an already-pending user the provisioner
    keeps that user's existing password and only re-issues the activation
    link (resend semantics) — the claim password is ignored.
    """
    candidate = await _apply_as_anonymous(session, candidate_data, job_id, payload)

    try:
        await provisioner(
            candidate_data.email,
            claim_password,
            candidate_data.full_name,
            privacy_accepted=True,
            terms_accepted=True,
            session=session,
            ip_address=payload.consent_ip,
            user_agent=payload.consent_ua,
        )
        await record_audit_event(
            session,
            actor_user_id=None,
            action="candidate_register_via_apply",
            target_type="CandidateProfile",
            target_id=candidate.id,  # type: ignore[arg-type]  # model id is int | None pre-flush; always set once persisted
            ip_address=payload.consent_ip,
        )
    except EmailAlreadyExistsError:
        # Race: a registration landed between our pre-check and here.
        # Surface to the caller so the apply also fails cleanly.
        raise
    return candidate


async def _apply_as_authenticated(
    session: AsyncSession,
    candidate_data: CandidateProfileCreate,
    job_id: int,
    payload: CandidateApplicationPayload,
    candidate_user: User,
) -> CandidateProfile:
    """Logged-in candidate apply (user supplied).

    Skips per-application consent writes (consent was already captured at
    activation time) and defensively links the profile to the User row in
    case activation didn't already do so.
    """
    candidate = await upsert_candidate_and_application(
        session, candidate_data, job_id, payload
    )

    if candidate.user_id is None:
        candidate.user_id = candidate_user.id

    await session.flush()
    await session.refresh(candidate)
    return candidate


async def create_candidate_profile(
    candidate_data: CandidateProfileCreate,
    job_id: int,
    resume_file: bytes | None = None,
    resume_filename: str | None = None,
    fallback_resume_path: str | None = None,
    fallback_resume_filename: str | None = None,
    fallback_resume_hash: str | None = None,
    session: AsyncSession | None = None,
    consent_ip: str | None = None,
    consent_ua: str | None = None,
    service_concept: str | None = None,
    salary_expectations: str | None = None,
    strength: str | None = None,
    growth_area: str | None = None,
    *,
    candidate_user: User | None = None,
    claim_password: str | None = None,
    provisioner: CandidateProvisioner | None = None,
) -> CandidateProfileRead:
    """Create a candidate profile and application for a job.

    Dispatches to one of three flavor helpers by the (``candidate_user``,
    ``claim_password``) combo:

    * Anonymous apply (no user, no password) — ``_apply_as_anonymous``.
      If a profile already exists for the email, the application is attached
      to it but the profile is not modified (the submitter is unverified).
    * Anonymous claim (no user, password supplied) — ``_apply_as_claim``:
      submit the application AND register a candidate User in the same
      request. If the email is already taken by an active candidate user
      the apply is rejected upfront with ``EmailAlreadyExistsError`` and
      the password is irrelevant.
    * Logged-in candidate apply (user supplied) — ``_apply_as_authenticated``:
      use ``user.email`` instead of the form's email, snapshot the new
      resume on the Application, sync any updated identity fields onto the
      candidate's existing profile, and skip per-application consent writes.

    Raises:
        ValueError: If session is missing or file upload fails.
        JobNotFoundError: If the job does not exist.
        EmailAlreadyExistsError: If apply email belongs to an active
            candidate user.
        ApplicationAlreadyEditableError / ApplicationAlreadyLockedError: per
            ``check_no_blocking_application``.
    """
    if session is None:
        raise ValueError("Database session is required")

    job = await _get_published_job(session, job_id)

    # Logged-in candidates ignore the form's email field (it could mismatch
    # their session email and would let one user spoof another's submission).
    if candidate_user is not None:
        candidate_data = candidate_data.model_copy(
            update={"email": candidate_user.email}
        )

    if candidate_user is not None:
        # The fallback CV comes from the profile read under its lock, never
        # from the handler's earlier read: an admin replace in between could
        # have released that file (see ``lock_candidate_profile``).
        locked = await lock_candidate_profile(session, user_id=candidate_user.id)
        # Erased while this waited for the lock: refuse before any CV is
        # uploaded or row written. An erase deletes the user and clears the
        # profile's link, so ``locked`` is None then; a user with no linked
        # profile yet (linked by email below) is still legitimate.
        if (locked is not None and locked.deleted_at is not None) or (
            locked is None
            and await session.scalar(
                select(User.id).where(User.id == candidate_user.id)
            )  # pyright: ignore[reportArgumentType]
            is None
        ):
            raise CandidateNotFoundError("Candidate not found")
        if resume_file is None and locked is not None:
            fallback_resume_path = locked.resume_path
            fallback_resume_filename = locked.resume_filename
            fallback_resume_hash = locked.resume_hash

    resume_path, resume_filename, resume_hash = await _resolve_resume(
        resume_file,
        resume_filename,
        fallback_resume_path,
        fallback_resume_filename,
        fallback_resume_hash,
    )

    payload = CandidateApplicationPayload(
        resume_path=resume_path,
        consent_ip=consent_ip,
        consent_ua=consent_ua,
        service_concept=service_concept,
        salary_expectations=salary_expectations,
        strength=strength,
        growth_area=growth_area,
        # Logged-in flow already has consent on the profile — don't overwrite
        # the activation-time IP/UA with the current (possibly different
        # device's) values.
        skip_consent_write=candidate_user is not None,
        candidate_user=candidate_user,
        resume_filename=resume_filename,
        resume_hash=resume_hash,
    )

    if candidate_user is not None:
        candidate = await _apply_as_authenticated(
            session, candidate_data, job_id, payload, candidate_user
        )
    elif claim_password is not None:
        if provisioner is None:
            raise ValueError("A candidate provisioner is required for the claim flow")
        candidate = await _apply_as_claim(
            session, candidate_data, job_id, payload, claim_password, provisioner
        )
    else:
        candidate = await _apply_as_anonymous(session, candidate_data, job_id, payload)

    # Queued inside the transaction, NOT via defer_after_commit: queue_email
    # writes an outbox row on this session, and a post-commit hook runs after
    # the commit — the insert would land in a transaction nobody commits and
    # the email would vanish, which is the exact loss this outbox exists to
    # stop. Only the SQS nudge is deferred, from inside queue_email.
    await send_application_emails(candidate, job, session)

    # Extract and summarize the resume they applied with (only if one is on
    # file; the task no-ops otherwise). After commit so the worker reads the
    # persisted profile. This one is a pure SQS enqueue with
    # no session write, so deferring it is still correct.
    if candidate.resume_path and candidate.id is not None:
        _match_candidate_id = candidate.id
        defer_after_commit(lambda: enqueue_match_candidate_task(_match_candidate_id))
    return CandidateProfileRead.model_validate(candidate)


async def get_candidate_profile(
    user_id: int, session: AsyncSession
) -> CandidateProfile | None:
    """Look up the CandidateProfile linked to a given user, or None."""
    result = await session.execute(
        select(CandidateProfile).where(
            CandidateProfile.user_id == user_id  # type: ignore[arg-type]
        )
    )
    return result.scalar_one_or_none()
