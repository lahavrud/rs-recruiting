"""In-session password change.

Role-agnostic. Distinct from the forgot-password flow:
* this requires the existing session's access token AND the user's current
  password (defense against session-hijack-then-takeover);
* it revokes every refresh token except the current one, so leaked
  credentials can no longer ride parallel sessions;
* it clears the MFA code lock and pending login challenges (see
  ``_mfa_lockout.reset_mfa_lock``);
* a user with MFA on (every enrolled admin) must also give a current
  authenticator code. A stolen session plus a phished password must not be
  enough to take the account. A wrong code counts toward the account's MFA
  lock like a login code; a missing one is refused without counting.
"""

import logging
from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from rs_shared.core.infrastructure.security import (
    get_password_hash,
    hash_token,
    is_password_valid,
)
from rs_shared.models import User, UserMfa
from rs_shared.services.auth._mfa_codes import check_totp
from rs_shared.services.auth._mfa_lockout import (
    ensure_not_locked,
    record_failed_code,
    reset_mfa_lock,
)
from rs_shared.services.auth.mfa import get_user_mfa
from rs_shared.services.auth.session_lock import (
    lock_user_sessions,
    revoke_user_sessions,
)
from rs_shared.services.exceptions import (
    InvalidCredentialsError,
    InvalidMfaCodeError,
)
from rs_shared.services.utils.audit import record_audit_event

logger = logging.getLogger(__name__)


async def change_user_password(
    user: User,
    current_password: str,
    new_password: str,
    current_refresh_token: str | None,
    session: AsyncSession,
    *,
    mfa_code: str | None = None,
    client_ip: str | None = None,
) -> None:
    """Replace the user's password + revoke other refresh tokens.

    Args:
        user: authenticated user (from ``get_current_user``).
        current_password: plain-text current password to verify.
        new_password: plain-text new password (caller has already
            run the complexity validator).
        current_refresh_token: the raw refresh token from the request's
            HttpOnly cookie. When supplied, the matching ``RefreshToken``
            row is preserved so the current session stays valid; every
            other row for this user is revoked.
        session: db session (caller owns the transaction).
        mfa_code: a current authenticator code; required when MFA is on.
        client_ip: for the wrong-code audit row and the lock email.

    Raises:
        InvalidCredentialsError: when current_password doesn't verify.
        MfaLockedError: MFA is on and the account's code step is locked
            (checked first), or this wrong code locked it.
        InvalidMfaCodeError: MFA is on and the code is missing or wrong.
    """
    # Re-fetch in the request's session so mutations get persisted. The
    # ``user`` passed in via the dep may be detached (e.g. cached identity
    # object from a previous request, or test-override stubs).
    persisted = (
        await session.execute(
            select(User).where(User.id == user.id)  # pyright: ignore[reportArgumentType]
        )
    ).scalar_one()

    assert persisted.id is not None
    mfa = await get_user_mfa(session, persisted.id)
    if mfa is not None and mfa.enabled_at is None:
        mfa = None  # a pending enrolment is not MFA on
    if mfa is not None:
        ensure_not_locked(mfa, datetime.now(timezone.utc))

    if not is_password_valid(current_password, persisted.hashed_password):
        raise InvalidCredentialsError("current_password_incorrect")
    new_hash = get_password_hash(new_password)

    # The per-user session lock (#1252) before any write, and after both
    # bcrypt calls: every refresh of this user waits while we hold it.
    await lock_user_sessions(session, persisted.id)
    # The code after the password, so a wrong password never burns a code; and
    # after the user-row lock: claiming the code's time-step locks the user_mfa
    # row, and password reset and the break-glass reset lock "user" first and
    # user_mfa second. The opposite order here could deadlock with them.
    if mfa is not None:
        await _require_current_code(persisted, mfa, mfa_code, client_ip, session)
    persisted.hashed_password = new_hash

    # Drop every refresh token for this user except the one carrying the
    # current session's cookie — the user stays logged in here, every
    # other parallel session is forcibly signed out. Delete-on-rotate is
    # the project-wide refresh-token cleanup policy; rows no longer linger
    # with ``is_revoked = True``.
    await revoke_user_sessions(
        session,
        persisted.id,
        keep_hash=hash_token(current_refresh_token) if current_refresh_token else None,
    )
    # The old password's MFA lock and pending code steps die with it.
    await reset_mfa_lock(session, persisted.id)

    await record_audit_event(
        session,
        actor_user_id=persisted.id,
        action="password_changed",
        target_type="User",
        target_id=persisted.id,
        detail=f"changed_at={datetime.now(timezone.utc).isoformat()}",
    )


async def _require_current_code(
    user: User,
    mfa: UserMfa,
    code: str | None,
    client_ip: str | None,
    session: AsyncSession,
) -> None:
    """Refuse unless ``code`` is a current, unused authenticator code.

    A missing code is a client that doesn't know about the step, not a guess,
    so it doesn't count toward the lock. A wrong one does (own session, so the
    count survives this transaction's rollback).
    """
    assert user.id is not None
    if not code:
        raise InvalidMfaCodeError("mfa_code_required")
    if not await check_totp(session, mfa, code):
        locked = await record_failed_code(
            user.id, user.email, client_ip, context="password_change"
        )
        raise locked or InvalidMfaCodeError("invalid_mfa_code")
