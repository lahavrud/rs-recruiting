"""Authenticated in-session password change endpoint."""

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy.ext.asyncio import AsyncSession

from rs_api.api.auth.refresh_cookie import RefreshCookie
from rs_api.infrastructure.dependencies import client_ip, get_current_user
from rs_api.infrastructure.error_handling import service_exception_to_http
from rs_api.infrastructure.limiter import get_limiter
from rs_shared.core.infrastructure.database import get_session
from rs_shared.core.infrastructure.transactions import transactional
from rs_shared.models import User
from rs_shared.schemas import ChangePasswordRequest
from rs_shared.services.auth.password_change import change_user_password
from rs_shared.services.exceptions import (
    InvalidCredentialsError,
    InvalidMfaCodeError,
    MfaLockedError,
)

# `/auth/me` namespace — role-agnostic. Sprint 11 candidates use this; the
# pattern is open to admin/company self-service down the road.
router = APIRouter(prefix="/auth/me", tags=["auth"])
limiter = get_limiter()


@router.post("/password", status_code=status.HTTP_204_NO_CONTENT)
@limiter.limit("5/hour")
async def change_password(
    request: Request,
    body: ChangePasswordRequest,
    raw_refresh: RefreshCookie,
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
) -> None:
    """Change the authenticated user's password.

    Wrong ``current_password`` → 401 ``current_password_incorrect``. A user
    with MFA on must also send ``mfa_code``: missing or wrong → 401
    ``invalid_mfa_code``, locked → 429 ``mfa_locked`` with ``Retry-After``.
    On success, every other refresh token for this user is revoked; the
    cookie carrying the current session is preserved so the request that
    submitted the change continues working.
    """
    try:
        async with transactional(session):
            await change_user_password(
                user,
                body.current_password,
                body.new_password,
                raw_refresh,
                session,
                mfa_code=body.mfa_code,
                client_ip=client_ip(request),
            )
    except (InvalidMfaCodeError, MfaLockedError) as e:
        raise service_exception_to_http(e) from e
    except InvalidCredentialsError as e:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="current_password_incorrect",
        ) from e
