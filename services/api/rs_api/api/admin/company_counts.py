"""Admin count of companies awaiting approval, for the nav badge and the home."""

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from rs_api.infrastructure.dependencies import get_current_admin
from rs_shared.core.infrastructure.database import get_session
from rs_shared.models import User
from rs_shared.schemas import PendingCompanyCount
from rs_shared.services.admin.companies import count_companies_awaiting_approval

router = APIRouter(prefix="/api/admin", tags=["admin"])


@router.get("/companies/pending/count", response_model=PendingCompanyCount)
async def get_pending_company_count(
    current_admin: User = Depends(get_current_admin),
    session: AsyncSession = Depends(get_session),
) -> PendingCompanyCount:
    """How many registered companies wait for approval (the admin nav badge).

    Companies already approved and not yet activated are not counted: they
    wait on the company, not on the admin.
    """
    return PendingCompanyCount(count=await count_companies_awaiting_approval(session))
