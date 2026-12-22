"""Token lifecycle: issuance, rotation, replay detection, and logout.

Login credential validation and lockout tracking live in ``login.py``.
Company registration lives in ``registration.py``.
"""

import logging
from datetime import datetime, timezone

from sqlalchemy import delete as sa_delete
from sqlalchemy import select, text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncSession

from rs_shared.core.infrastructure.security import (
    create_access_token,
    create_refresh_token,
    hash_token,
)
from rs_shared.enums import InviteTokenStatus
from rs_shared.models import (
    InviteToken,
    RefreshToken,
    UsedRefreshToken,
    User,
)
from rs_shared.services.auth.mfa import is_mfa_enabled
from rs_shared.services.auth.session_lock import revoke_user_sessions
from rs_shared.services.exceptions import InvalidCredentialsError
from rs_shared.services.utils.audit import (
    record_audit_event,
    record_audit_event_best_effort,
)

logger = logging.getLogger(__name__)

_NUKE_LOCK_TIMEOUT = "5s"  # see _nuke_user_refresh_tokens
_LOCK_NOT_AVAILABLE = "55P03"  # SQLSTATE of a lock_timeout


async def _delete_refresh_token(token_id: int) -> None:
    """Delete a refresh-token row in its own committed session.

    Must be used instead of ``session.delete()`` on the main request session
    when an exception is raised afterwards inside a ``transactional()`` block,
    because ``transactional()`` rolls back ALL pending changes on any exception.
    Using a separate session here (same pattern as ``login_throttle``)
    ensures the row is actually removed regardless of the outer transaction fate.

    Uses a direct DELETE statement (no prior SELECT) — idempotent if the row
    was already removed by a concurrent request.
    """
    from rs_shared.core.infrastructure.database import async_session as _session_factory

    async with _session_factory() as cleanup_session:
        await cleanup_session.execute(
            sa_delete(RefreshToken).where(
                RefreshToken.id == token_id  # pyright: ignore[reportArgumentType]
            )
        )
        await cleanup_session.commit()


async def _nuke_user_refresh_tokens(user_id: int) -> None:
    """Delete every active refresh token for a user on replay detection.

    Uses its own committed session for the same reason as ``_delete_refresh_token``:
    the caller raises ``InvalidCredentialsError`` afterwards, which rolls back the
    outer transactional() session and would undo a plain session.execute() delete.
    """
    from rs_shared.core.infrastructure.database import async_session as _session_factory

    async with _session_factory() as nuke_session:
        # This session waits for the user lock while the request's own session
        # is parked on us. Postgres can't see that cycle, so if the caller ever
        # held the lock here it would hang forever (no statement or lock
        # timeout is configured). refresh_user_tokens calls this before it
        # takes FOR SHARE; the timeout turns a regression into an error.
        await nuke_session.execute(
            text(f"SET LOCAL lock_timeout = '{_NUKE_LOCK_TIMEOUT}'")
        )
        await revoke_user_sessions(nuke_session, user_id)
        # A replayed token is a stolen-token signal (or two tabs refreshing
        # at once, see refresh_user_tokens): keep it past the app logs'
        # retention, next to the user's other auth events. Best-effort: a
        # failed audit write must not keep the stolen sessions alive.
        await record_audit_event_best_effort(
            nuke_session,
            actor_user_id=None,
            action="user.session_replay",
            target_type="User",
            target_id=user_id,
        )
        await nuke_session.commit()


def build_access_token(user: User, *, sid: int | None, mfa: bool) -> str:
    """The access token for one session. ``mfa`` mirrors the session's
    ``mfa_verified``: the SPA reads it, enforcement reads the session row."""
    return create_access_token(
        data={
            "sub": str(user.id),
            "email": user.email,
            "role": user.role.value,
            "sid": sid,
            "mfa": mfa,
        }
    )


async def create_user_tokens(
    user: User,
    session: AsyncSession,
    *,
    remember_me: bool = False,
    user_agent: str | None = None,
    mfa_verified: bool = False,
) -> tuple[str, str]:
    """Issue a new access + refresh token pair (a new session).

    ``mfa_verified`` only when the caller has just checked the second factor;
    an MFA user's session without it is refused (``get_current_user``).
    Returns (access_token, raw_refresh_token).
    """
    assert user.id is not None

    raw_refresh, hashed_refresh, expires_at = create_refresh_token(
        remember_me=remember_me
    )
    db_token = RefreshToken(
        token_hash=hashed_refresh,
        user_id=user.id,
        expires_at=expires_at,
        remember_me=remember_me,
        user_agent=user_agent,
        mfa_verified=mfa_verified,
    )
    session.add(db_token)
    # Flush to get the auto-generated PK so we can embed it in the JWT.
    # The caller's transactional() context still controls the commit.
    await session.flush()

    access_token = build_access_token(user, sid=db_token.id, mfa=mfa_verified)
    return access_token, raw_refresh


async def refresh_user_tokens(
    raw_refresh_token: str, session: AsyncSession
) -> tuple[str, str, bool]:
    """Validate and rotate a refresh token.

    Returns (new_access_token, new_raw_refresh_token, remember_me).
    remember_me is carried through from the original login so cookie
    persistence survives token rotation.
    """
    token_hash = hash_token(raw_refresh_token)

    # Replay detection: if this hash appears in the used-token store, an
    # already-consumed token has been presented again — strong signal of theft.
    # Expired used-hash records are cleaned up passively here; bulk cleanup
    # is left for a future scheduled job.
    used_result = await session.execute(
        select(UsedRefreshToken).where(
            UsedRefreshToken.token_hash == token_hash  # pyright: ignore[reportArgumentType]
        )
    )
    used_record = used_result.scalar_one_or_none()
    if used_record is not None:
        if used_record.expires_at > datetime.now(timezone.utc):
            # Two simultaneous refresh requests sharing one token will also trip
            # this path — accepted trade-off of single-use rotation.
            try:
                await _nuke_user_refresh_tokens(used_record.user_id)
            except DBAPIError as e:
                if getattr(e.orig, "sqlstate", None) != _LOCK_NOT_AVAILABLE:
                    raise
                # The other sessions live on for now, but a suspected replay
                # is still refused (401, below), never handed a token.
                logger.error(
                    "refresh_token_replay_nuke_failed",
                    extra={"user_id": used_record.user_id},
                )
            logger.warning(
                "refresh_token_replay_detected",
                extra={"user_id": used_record.user_id},
            )
            raise InvalidCredentialsError("Invalid or expired refresh token")
        else:
            await session.delete(used_record)

    result = await session.execute(
        select(RefreshToken).where(
            RefreshToken.token_hash == token_hash  # pyright: ignore[reportArgumentType]
        )
    )
    db_token = result.scalar_one_or_none()

    if db_token is None:
        raise InvalidCredentialsError("Invalid or expired refresh token")

    # Expired-on-discovery rows are deleted on the way out so the
    # ``refreshtoken`` table doesn't accumulate dead state without a
    # cleanup path. Uses a separate committed session because
    # the outer transactional() block rolls back on the InvalidCredentialsError
    # that follows — a plain session.delete() would be undone. The HTTP
    # behaviour is unchanged — the caller still gets 401.
    if db_token.expires_at.replace(tzinfo=timezone.utc) < datetime.now(timezone.utc):
        assert db_token.id is not None
        await _delete_refresh_token(db_token.id)
        raise InvalidCredentialsError("Invalid or expired refresh token")

    # The rotating side of the per-user session lock (#1252, see
    # ``lock_user_sessions``): FOR SHARE waits for any revocation in flight,
    # and holds off new ones until we commit. Taken here and not earlier: the
    # replay nuke above locks in its own session, which would wait on us.
    user_result = await session.execute(
        select(User)
        .where(User.id == db_token.user_id)  # pyright: ignore[reportArgumentType]
        .with_for_update(read=True)
    )
    user = user_result.scalar_one_or_none()
    if user is None or not user.is_active:
        assert db_token.id is not None
        await _delete_refresh_token(db_token.id)
        raise InvalidCredentialsError("Invalid or expired refresh token")

    # A session that never passed the second factor of a user who now has MFA
    # on (e.g. it raced the enrolment's revocation) must not be renewed.
    if not db_token.mfa_verified and await is_mfa_enabled(session, db_token.user_id):
        assert db_token.id is not None
        await _delete_refresh_token(db_token.id)
        logger.warning(
            "refresh_unverified_mfa_session", extra={"user_id": db_token.user_id}
        )
        raise InvalidCredentialsError("Invalid or expired refresh token")

    remember_me = db_token.remember_me
    user_agent = db_token.user_agent
    mfa_verified = db_token.mfa_verified
    token_user_id = db_token.user_id
    token_expires_at = db_token.expires_at

    # Rotate: consume the token and record its hash atomically so a later
    # replay is detected. Conditional on the row still existing: we read it
    # before taking the lock, so a revocation that committed while we waited,
    # or another tab's refresh of the same token, has removed it. Rotating
    # from that stale read would bring a signed-out session back.
    consumed = await session.execute(
        sa_delete(RefreshToken)
        .where(RefreshToken.id == db_token.id)  # pyright: ignore[reportArgumentType]
        .returning(RefreshToken.id)  # pyright: ignore[reportArgumentType]
    )
    if consumed.first() is None:
        raise InvalidCredentialsError("Invalid or expired refresh token")
    session.add(
        UsedRefreshToken(
            token_hash=token_hash,
            user_id=token_user_id,
            expires_at=token_expires_at,
        )
    )
    await session.flush()

    access_token, raw_refresh = await create_user_tokens(
        user,
        session,
        remember_me=remember_me,
        user_agent=user_agent,
        mfa_verified=mfa_verified,
    )
    return access_token, raw_refresh, remember_me


async def logout_user(
    raw_refresh_token: str | None,
    session: AsyncSession,
) -> None:
    """End the session: delete the refresh-token row and record its hash.

    The 10-minute access token TTL (shortened from 30 min as part of the
    Redis removal) is the accepted tolerance window after logout. A row
    already consumed by a refresh in another tab is left alone.
    """
    if not raw_refresh_token:
        return
    token_hash = hash_token(raw_refresh_token)
    # The refresh's order, or the two deadlock (#1256 review): the token
    # owner's user row FOR SHARE, then the token row, then its hash. Without
    # the user lock, account deletion (user row, then its cascade) deadlocks.
    owner = select(RefreshToken.user_id).where(RefreshToken.token_hash == token_hash)  # pyright: ignore[reportArgumentType]
    await session.execute(
        select(User.id)
        .where(User.id == owner.scalar_subquery())  # pyright: ignore[reportArgumentType]
        .with_for_update(read=True)
    )
    consumed = (
        await session.execute(
            sa_delete(RefreshToken)
            .where(RefreshToken.token_hash == token_hash)  # pyright: ignore[reportArgumentType]
            .returning(RefreshToken.user_id, RefreshToken.expires_at)  # pyright: ignore[reportArgumentType]
        )
    ).first()
    if consumed is not None:
        session.add(
            UsedRefreshToken(
                token_hash=token_hash,
                user_id=consumed.user_id,
                expires_at=consumed.expires_at,
            )
        )


async def get_invite_by_hash(token: str, session: AsyncSession) -> InviteToken | None:
    """Look up an invite token record by its hashed value, or None."""
    result = await session.execute(
        select(InviteToken).where(InviteToken.token_hash == hash_token(token))  # type: ignore[arg-type]
    )
    return result.scalar_one_or_none()


async def mark_invite_used(token: str, session: AsyncSession) -> None:
    """Mark the invite DB record as used after successful registration."""
    result = await session.execute(
        select(InviteToken).where(InviteToken.token_hash == hash_token(token))  # type: ignore[arg-type]  # SQLAlchemy column comparison; stubs incomplete
    )
    record = result.scalar_one_or_none()
    if record and record.status == InviteTokenStatus.PENDING:
        record.status = InviteTokenStatus.USED
        record.used_at = datetime.now(timezone.utc)
        session.add(record)
        await record_audit_event(
            session,
            actor_user_id=None,
            action="invite_used",
            target_type="invite",
            target_id=record.id,
            detail=record.email,
        )
