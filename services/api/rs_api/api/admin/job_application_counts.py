"""Admin per-job application counts, for the admin home page."""

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from rs_api.infrastructure.dependencies import get_current_admin
from rs_shared.core.infrastructure.database import get_session
from rs_shared.models import User
from rs_shared.schemas.admin_job_counts import JobApplicationCounts
from rs_shared.services.admin.job_application_counts import (
    get_job_application_counts,
)

router = APIRouter(prefix="/api/admin", tags=["admin"])


@router.get("/jobs/application-counts", response_model=list[JobApplicationCounts])
async def list_job_application_counts(
    current_admin: User = Depends(get_current_admin),
    session: AsyncSession = Depends(get_session),
) -> list[JobApplicationCounts]:
    """Jobs ordered by what needs attention, each with pipeline counts."""
    return await get_job_application_counts(session)
