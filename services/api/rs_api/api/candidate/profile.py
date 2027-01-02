"""Authenticated candidate self-service profile endpoints."""

from typing import Any

from fastapi import APIRouter, Depends, File, HTTPException, Request, UploadFile, status
from pydantic import ValidationError as PydanticValidationError
from sqlalchemy.ext.asyncio import AsyncSession

from rs_api.api.uploads import read_resume_upload
from rs_api.infrastructure.dependencies import client_ip, get_current_candidate
from rs_api.infrastructure.error_handling import service_exception_to_http
from rs_api.infrastructure.limiter import enforce_cv_upload_limit
from rs_shared.core.infrastructure.database import get_session
from rs_shared.core.infrastructure.transactions import transactional
from rs_shared.core.services.storage import get_storage_provider
from rs_shared.models import CandidateProfile, User
from rs_shared.schemas import (
    CandidateEmailPreferencesUpdate,
    CandidateMeRead,
    CandidateMeUpdate,
)
from rs_shared.services.candidate.email_preferences import set_status_emails
from rs_shared.services.candidate.profile import (
    apply_identity_patch,
    remove_resume,
    replace_resume,
)
from rs_shared.services.exceptions import CandidateNotFoundError

router = APIRouter(prefix="/api/candidate", tags=["candidate"])


def _to_me_read(user: User, profile: CandidateProfile) -> CandidateMeRead:
    """Project the User + CandidateProfile pair into the /me response shape."""
    return CandidateMeRead(
        id=profile.id,  # type: ignore[arg-type]  # model id is int | None pre-flush; always set once persisted
        email=user.email,
        full_name=profile.full_name,
        phone=profile.phone,
        linkedin_url=profile.linkedin_url,
        resume_path=profile.resume_path,
        resume_filename=profile.resume_filename,
        consent_given_at=profile.consent_given_at,
        consent_policy_version=profile.consent_policy_version,
        created_at=profile.created_at,
        status_emails_off_at=profile.status_emails_off_at,
    )


@router.get("/me", response_model=CandidateMeRead)
async def get_me(
    current: tuple[User, CandidateProfile] = Depends(get_current_candidate),
) -> CandidateMeRead:
    """Return the authenticated candidate's own profile (identity + consent)."""
    user, profile = current
    return _to_me_read(user, profile)


@router.patch("/me", response_model=CandidateMeRead)
async def patch_me(
    request: Request,
    body: dict[str, Any],
    current: tuple[User, CandidateProfile] = Depends(get_current_candidate),
    session: AsyncSession = Depends(get_session),
) -> CandidateMeRead:
    """Patch full_name / phone / linkedin_url.

    Email is intentionally NOT editable — the schema rejects ``email`` via
    ``extra="forbid"`` rather than silently dropping it, so a client trying
    to change it gets a clear 400.
    """
    if "email" in body:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="email_not_editable",
        )
    try:
        patch = CandidateMeUpdate.model_validate(body)
    except PydanticValidationError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            # Stringify each error: Pydantic's raw errors() can contain
            # non-JSON-serializable values (URL objects, etc.) that crash
            # FastAPI's response serialization.
            detail=[str(e) for e in exc.errors()],
        ) from exc

    user, profile = current
    try:
        async with transactional(session):
            await apply_identity_patch(
                profile,
                patch,
                session,
                actor_user_id=user.id,
                ip_address=client_ip(request),
            )
    except ValueError as e:
        # Extension-lock on resume_filename rename + the "rename without
        # a stored resume" guard both raise here.
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=str(e),
        ) from e
    return _to_me_read(user, profile)


@router.patch("/me/email-preferences", response_model=CandidateMeRead)
async def patch_email_preferences(
    request: Request,
    body: CandidateEmailPreferencesUpdate,
    current: tuple[User, CandidateProfile] = Depends(get_current_candidate),
    session: AsyncSession = Depends(get_session),
) -> CandidateMeRead:
    """Turn the status-update emails (decline, job closed) on or off."""
    user, profile = current
    async with transactional(session):
        await set_status_emails(
            profile,
            body.status_emails,
            session,
            actor_user_id=user.id,
            ip_address=client_ip(request),
        )
    return _to_me_read(user, profile)


@router.post("/me/resume", response_model=CandidateMeRead)
async def upload_resume(
    request: Request,
    resume: UploadFile = File(...),
    current: tuple[User, CandidateProfile] = Depends(get_current_candidate),
    session: AsyncSession = Depends(get_session),
) -> CandidateMeRead:
    """Upload (or replace) the candidate's profile-level resume.

    10 CV uploads an hour per account, shared with the application edit.
    """
    user, profile = current
    enforce_cv_upload_limit(user.id)  # pyright: ignore[reportArgumentType]
    content = await read_resume_upload(resume)
    filename = resume.filename or "resume"
    try:
        async with transactional(session):
            await replace_resume(
                profile,
                content,
                filename,
                get_storage_provider(),
                session,
                actor_user_id=user.id,
                ip_address=client_ip(request),
            )
    except CandidateNotFoundError as e:
        raise service_exception_to_http(e) from e
    except ValueError as e:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="invalid_resume",
        ) from e
    return _to_me_read(user, profile)


@router.delete("/me/resume", response_model=CandidateMeRead)
async def delete_resume(
    request: Request,
    current: tuple[User, CandidateProfile] = Depends(get_current_candidate),
    session: AsyncSession = Depends(get_session),
) -> CandidateMeRead:
    """Idempotent resume removal."""
    user, profile = current
    async with transactional(session):
        await remove_resume(
            profile,
            get_storage_provider(),
            session,
            actor_user_id=user.id,
            ip_address=client_ip(request),
        )
    return _to_me_read(user, profile)
