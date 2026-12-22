"""The per-user session lock: refresh-token rotation vs revocation (#1252).

A refresh takes ``FOR SHARE`` on the user row before it rotates (in
``session.refresh_user_tokens``); every revocation takes ``FOR NO KEY UPDATE``
on it first, through these two functions. See ``.claude/rules/auth.md``.
"""

from sqlalchemy import delete as sa_delete
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from rs_shared.models import RefreshToken, User


async def lock_user_sessions(session: AsyncSession, user_id: int) -> None:
    """The revoking side of the per-user session lock (#1252).

    ``FOR NO KEY UPDATE`` on the user row, held until the transaction ends.
    ``refresh_user_tokens`` takes ``FOR SHARE`` on the same row before it
    rotates, so a rotation either committed already (its new row is visible to
    our DELETE) or waits for us and then finds its token gone. Without it a
    DELETE at READ COMMITTED skips a row inserted by a rotation still in
    flight, and the "signed out" session lives on.

    Take it before locking or writing any of the user's ``refreshtoken`` rows:
    a refresh holds the user row and then waits on its token row, so the
    reverse order deadlocks. NO KEY UPDATE, not FOR UPDATE: it must conflict
    with the refresh's FOR SHARE, not with the FK checks of a login's insert.
    """
    await session.execute(
        select(User.id)
        .where(User.id == user_id)  # pyright: ignore[reportArgumentType]
        .with_for_update(key_share=True)
    )


async def revoke_user_sessions(
    session: AsyncSession,
    user_id: int,
    *,
    keep_id: int | None = None,
    keep_hash: str | None = None,
) -> int:
    """Delete the user's refresh tokens under the session lock; returns the count.

    ``keep_id`` / ``keep_hash`` spare the one session doing the revoking. A
    caller that locks other rows first must call ``lock_user_sessions`` before
    them; taking the lock again here is then free.
    """
    await lock_user_sessions(session, user_id)
    stmt = sa_delete(RefreshToken).where(
        RefreshToken.user_id == user_id  # pyright: ignore[reportArgumentType]
    )
    if keep_id is not None:
        stmt = stmt.where(RefreshToken.id != keep_id)  # pyright: ignore[reportArgumentType]
    if keep_hash is not None:
        stmt = stmt.where(RefreshToken.token_hash != keep_hash)  # pyright: ignore[reportArgumentType]
    result = await session.execute(stmt)
    return result.rowcount  # pyright: ignore[reportAttributeAccessIssue]
