"""Admin page for one company: its profile, account state, jobs and delete impact."""

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from rs_api.infrastructure.dependencies import get_current_admin
from rs_api.infrastructure.error_handling import service_exception_to_http
from rs_shared.core.infrastructure.database import get_session
from rs_shared.models import User
from rs_shared.schemas.admin_company_page import AdminCompanyPage
from rs_shared.services.admin.company_page import get_company_page
from rs_shared.services.exceptions import CompanyNotFoundError

router = APIRouter(prefix="/api/admin", tags=["admin"])


@router.get("/companies/profile/{profile_id}/page", response_model=AdminCompanyPage)
async def get_admin_company_page(
    profile_id: int,
    current_admin: User = Depends(get_current_admin),
    session: AsyncSession = Depends(get_session),
) -> AdminCompanyPage:
    """One company for the admin's company page, by its profile id.

    `account` says where its sign-in account stands (none, awaiting approval,
    approval link expired, invited, active). `delete_impact` counts what a
    delete takes with it: its jobs, every application on them, and its account.
    """
    try:
        return await get_company_page(session, profile_id)
    except CompanyNotFoundError as e:
        raise service_exception_to_http(e) from e
