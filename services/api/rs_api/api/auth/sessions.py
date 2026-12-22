"""Session listing and revocation endpoints — available to all authenticated users."""

import logging
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from rs_api.api.auth.refresh_cookie import RefreshCookie, clear_refresh_cookie
from rs_api.infrastructure.dependencies import client_ip, get_current_user
from rs_api.infrastructure.limiter import get_limiter
from rs_shared.core.infrastructure.database import get_session
from rs_shared.core.infrastructure.security import hash_token
from rs_shared.core.infrastructure.transactions import transactional
from rs_shared.models import RefreshToken, User
from rs_shared.schemas.auth import SessionRead
from rs_shared.services.auth.session_lock import (
    lock_user_sessions,
    revoke_user_sessions,
)
from rs_shared.services.utils.audit import record_audit_event

logger = logging.getLogger(__name__)

limiter = get_limiter()


_NO_STORE = {"Cache-Control": "no-store"}


def no_store(response: Response) -> None:
    """Session data is per-user and cookie-dependent: never cacheable."""
    response.headers.update(_NO_STORE)


# The paths live under ``/auth`` because the refresh cookie is ``Path=/auth``:
# the browser never sends it to ``/api/auth/...``, which is why ``is_current``
# was always false. ``sessions_alias.py`` re-registers these handlers under the
# old ``/api/auth/sessions`` paths for one release.
router = APIRouter(tags=["auth"], dependencies=[Depends(no_store)])
_CANON = "/auth/sessions"


def _current_hash(raw_refresh: str | None) -> str | None:
    return hash_token(raw_refresh) if raw_refresh else None


@router.get(_CANON, response_model=list[SessionRead])
@limiter.shared_limit("60/minute", scope="sessions-list")
async def list_sessions(
    request: Request,
    raw_refresh: RefreshCookie,
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
) -> list[SessionRead]:
    """List active (non-expired) sessions for the current user.

    The session whose refresh-token cookie matches the current request is
    marked ``is_current=True`` so the client can distinguish it.
    """
    now = datetime.now(timezone.utc)
    result = await session.execute(
        select(RefreshToken)
        .where(
            RefreshToken.user_id == current_user.id,  # type: ignore[arg-type]
            RefreshToken.expires_at > now,  # type: ignore[operator]
        )
        .order_by(RefreshToken.created_at.desc())
    )
    tokens = list(result.scalars().all())

    current_hash = _current_hash(raw_refresh)

    return [
        SessionRead(
            id=t.id,  # type: ignore[arg-type]
            created_at=t.created_at,
            expires_at=t.expires_at,
            user_agent=t.user_agent,
            is_current=(current_hash is not None and t.token_hash == current_hash),
        )
        for t in tokens
    ]


@router.delete(_CANON + "/others", status_code=status.HTTP_204_NO_CONTENT)
@limiter.shared_limit("10/minute", scope="sessions-revoke-others")
async def revoke_other_sessions(
    request: Request,
    raw_refresh: RefreshCookie,
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
) -> None:
    """Sign out everywhere else: revoke every session except this device's.

    The current session is identified by the refresh cookie. If it is missing
    or isn't one of the user's sessions we delete nothing (409) rather than
    degrade into "log out everywhere". MFA state is untouched, so a verified
    admin session stays verified. Declared before ``/{session_id}`` so
    ``others`` is not parsed as an id.
    """
    current_hash = _current_hash(raw_refresh)
    async with transactional(session):
        # Session lock before the cookie-row lock (#1252, see auth.md): a
        # refresh holds the user row, then waits on its token row, so the
        # reverse order deadlocks. Any refresh has now committed or waits.
        await lock_user_sessions(session, current_user.id)  # type: ignore[arg-type]
        # Redundant behind the user lock; kept so this device's own rotation
        # can never have its new row deleted below (logging this device out).
        current = (
            await session.execute(
                select(RefreshToken.id)
                .where(
                    RefreshToken.user_id == current_user.id,  # type: ignore[arg-type]
                    RefreshToken.token_hash == current_hash,  # type: ignore[arg-type]
                    RefreshToken.expires_at > datetime.now(timezone.utc),  # type: ignore[operator]
                )
                .with_for_update()
            )
        ).scalar_one_or_none()
        if current is None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="current_session_unknown",
                headers=_NO_STORE,
            )
        count = await revoke_user_sessions(
            session,
            current_user.id,  # type: ignore[arg-type]
            keep_id=current,
        )
        await record_audit_event(
            session,
            actor_user_id=current_user.id,
            action="user.session_revoke_others",
            target_type="User",
            target_id=current_user.id,  # pyright: ignore[reportArgumentType]
            detail=f"count={count}",
            ip_address=client_ip(request),
        )

    logger.info("other_sessions_revoked", extra={"user_id": str(current_user.id)})


@router.delete(_CANON + "/{session_id}", status_code=status.HTTP_204_NO_CONTENT)
@limiter.limit("30/minute")
async def revoke_session(
    request: Request,
    response: Response,
    session_id: int,
    raw_refresh: RefreshCookie,
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
) -> None:
    """Revoke a specific session by its DB id.

    Returns 404 when the session does not exist or belongs to another user —
    the two cases are intentionally indistinguishable to avoid oracle attacks.
    """
    async with transactional(session):
        # Lock first (#1252): a session rotating right now has either committed
        # (its row has a new id: 404) or waits, then finds its token gone (401).
        await lock_user_sessions(session, current_user.id)  # type: ignore[arg-type]
        result = await session.execute(
            select(RefreshToken).where(
                RefreshToken.id == session_id,  # type: ignore[arg-type]
                RefreshToken.user_id == current_user.id,  # type: ignore[arg-type]
            )
        )
        token = result.scalar_one_or_none()
        if token is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="session_not_found",
                headers=_NO_STORE,
            )

        # Delete the row directly — no UsedRefreshToken entry.
        # If the revoked browser tries to refresh, it gets db_token=None → 401
        # (not the "replay" path), so _nuke_user_refresh_tokens is never
        # triggered and other sessions are not affected.
        # Revoking this device's own row also drops its (now dead) cookie.
        is_current = token.token_hash == _current_hash(raw_refresh)
        await session.delete(token)
        await record_audit_event(
            session,
            actor_user_id=current_user.id,
            action="user.session_revoke",
            target_type="User",
            target_id=current_user.id,  # pyright: ignore[reportArgumentType]
            detail=f"session_id={session_id}",
            ip_address=client_ip(request),
        )

    if is_current:
        clear_refresh_cookie(response)

    logger.info(
        "session_revoked",
        extra={"user_id": str(current_user.id), "session_id": session_id},
    )


@router.delete(_CANON, status_code=status.HTTP_204_NO_CONTENT)
@limiter.shared_limit("10/minute", scope="sessions-revoke-all")
async def revoke_all_sessions(
    request: Request,
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
) -> None:
    """Revoke all sessions, this device included (the SPA uses ``/others``)."""
    async with transactional(session):
        # rowcount of the DELETE itself: a separate SELECT could miss a session
        # created between the two statements.
        count = await revoke_user_sessions(session, current_user.id)  # type: ignore[arg-type]
        await record_audit_event(
            session,
            actor_user_id=current_user.id,
            action="user.session_revoke_all",
            target_type="User",
            target_id=current_user.id,  # pyright: ignore[reportArgumentType]
            detail=f"count={count}",
            ip_address=client_ip(request),
        )

    logger.info(
        "all_sessions_revoked",
        extra={"user_id": str(current_user.id), "session_count": count},
    )
