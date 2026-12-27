"""The calling admin's own details (the settings page's profile section)."""

from fastapi import APIRouter, Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession

from rs_api.infrastructure.dependencies import client_ip, get_current_admin
from rs_shared.core.infrastructure.database import get_session
from rs_shared.core.infrastructure.transactions import transactional
from rs_shared.models import User
from rs_shared.schemas import AdminProfileRead, AdminProfileUpdate
from rs_shared.services.admin.admin_profile import (
    get_admin_profile,
    update_admin_profile,
)

router = APIRouter(prefix="/api/admin/me", tags=["admin"])


@router.get("/profile", response_model=AdminProfileRead)
async def read_my_profile(
    current_admin: User = Depends(get_current_admin),
    session: AsyncSession = Depends(get_session),
) -> AdminProfileRead:
    """The calling admin's email, name and phone (empty until first saved)."""
    return await get_admin_profile(session, current_admin)


@router.patch("/profile", response_model=AdminProfileRead)
async def update_my_profile(
    body: AdminProfileUpdate,
    request: Request,
    current_admin: User = Depends(get_current_admin),
    session: AsyncSession = Depends(get_session),
) -> AdminProfileRead:
    """Save the calling admin's name and phone; fields left out keep their value.

    The email is the login and is not changed here.
    """
    async with transactional(session):
        return await update_admin_profile(
            session, current_admin, body, client_ip=client_ip(request)
        )
