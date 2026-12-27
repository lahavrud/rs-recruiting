"""Admin endpoint for RS's decline email to a candidate."""

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from rs_api.infrastructure.dependencies import get_current_admin
from rs_api.infrastructure.error_handling import service_exception_to_http
from rs_shared.core.infrastructure.database import get_session
from rs_shared.models import User
from rs_shared.schemas import DeclineEmailPreview
from rs_shared.services.admin.decline_email import preview_decline_email
from rs_shared.services.exceptions import ApplicationNotFoundError

router = APIRouter(prefix="/api/admin", tags=["admin"])


@router.get(
    "/applications/{application_id}/decline-email",
    response_model=DeclineEmailPreview,
)
async def get_decline_email_preview(
    application_id: int,
    current_admin: User = Depends(get_current_admin),
    session: AsyncSession = Depends(get_session),
) -> DeclineEmailPreview:
    """The decline email this candidate would get now, rendered from the real
    template, and when they last got one for this application. Sends nothing."""
    try:
        return await preview_decline_email(application_id, session)
    except ApplicationNotFoundError as e:
        raise service_exception_to_http(e) from e
