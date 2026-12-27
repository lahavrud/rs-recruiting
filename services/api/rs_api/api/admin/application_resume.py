"""Admin endpoint: replace the CV on an application (from the job page)."""

from fastapi import APIRouter, Depends, File, HTTPException, Request, UploadFile, status
from sqlalchemy.ext.asyncio import AsyncSession

from rs_api.api.uploads import read_resume_upload
from rs_api.infrastructure.dependencies import client_ip, get_current_admin
from rs_api.infrastructure.error_handling import service_exception_to_http
from rs_shared.core.infrastructure.database import get_session
from rs_shared.core.infrastructure.transactions import transactional
from rs_shared.core.services.storage import get_storage_provider
from rs_shared.models import User
from rs_shared.schemas import ApplicationWithDetails
from rs_shared.services.admin.application_resume import replace_application_resume
from rs_shared.services.exceptions import (
    ApplicationNotEditableError,
    ApplicationNotFoundError,
)

router = APIRouter(prefix="/api/admin", tags=["admin"])


@router.put(
    "/applications/{application_id}/resume",
    response_model=ApplicationWithDetails,
)
async def replace_application_resume_endpoint(
    application_id: int,
    request: Request,
    resume: UploadFile = File(...),
    current_admin: User = Depends(get_current_admin),
    session: AsyncSession = Depends(get_session),
) -> ApplicationWithDetails:
    """Replace the application's CV (and the profile's when it is the same file).

    Same checks as a candidate's own upload: PDF or DOCX by extension, never
    by the declared type (422 ``unsupported_file_type``), up to 10 MB (413
    ``file_too_large``), and the bytes must be what the extension says (400
    ``invalid_resume``, including an unsafe DOCX). 409 when the application is
    withdrawn or the candidate was deleted. No rate limit: admins only.
    """
    content = await read_resume_upload(resume)
    try:
        async with transactional(session):
            return await replace_application_resume(
                application_id,
                content,
                resume.filename or "resume",
                get_storage_provider(),
                session,
                actor_user_id=current_admin.id,
                ip_address=client_ip(request),
            )
    except (ApplicationNotFoundError, ApplicationNotEditableError) as exc:
        raise service_exception_to_http(exc) from exc
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="invalid_resume"
        ) from exc
