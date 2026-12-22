"""Tests for src/services/auth/session.py — token issuance, rotation, replay detection.

Login credential tests (authenticate_user) live in test_login.py.
"""

import asyncio
from datetime import datetime, timedelta, timezone
from unittest.mock import AsyncMock, patch

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from rs_shared.core.infrastructure.security import (
    decode_access_token,
    get_password_hash,
    hash_token,
)
from rs_shared.core.infrastructure.transactions import transactional
from rs_shared.enums import InviteTokenStatus, UserRole
from rs_shared.models import (
    InviteToken,
    RefreshToken,
    UsedRefreshToken,
    User,
    UserMfa,
)
from rs_shared.services.auth.session import (
    _nuke_user_refresh_tokens,
    create_user_tokens,
    get_invite_by_hash,
    logout_user,
    refresh_user_tokens,
)
from rs_shared.services.auth.session_lock import lock_user_sessions
from rs_shared.services.exceptions import InvalidCredentialsError
from tests.conftest import (
    TestSessionLocal,
    assert_session_lock_first,
    audit_rows,
    recorded_sql,
    rotation_in_flight,
    wait_for_lock_waiter,
)


def _active_user(email: str = "session-test@example.com") -> User:
    return User(
        email=email,
        hashed_password=get_password_hash("password"),
        role=UserRole.COMPANY,
        is_active=True,
    )


# ── create_user_tokens ───────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_create_user_tokens_returns_token_pair(session: AsyncSession):
    """create_user_tokens returns non-empty access and refresh token strings."""
    user = _active_user()
    session.add(user)
    await session.commit()
    await session.refresh(user)

    access, refresh = await create_user_tokens(user, session)

    assert isinstance(access, str) and len(access) > 0
    assert isinstance(refresh, str) and len(refresh) > 0


@pytest.mark.asyncio
async def test_create_user_tokens_persists_refresh_row(session: AsyncSession):
    """create_user_tokens writes a RefreshToken row keyed by the returned raw token."""
    user = _active_user("persist@example.com")
    session.add(user)
    await session.commit()
    await session.refresh(user)

    _, raw_refresh = await create_user_tokens(user, session)
    await session.commit()

    result = await session.execute(
        select(RefreshToken).where(
            RefreshToken.token_hash == hash_token(raw_refresh)  # pyright: ignore[reportArgumentType]
        )
    )
    db_token = result.scalar_one_or_none()
    assert db_token is not None
    assert db_token.user_id == user.id


@pytest.mark.asyncio
async def test_create_user_tokens_remember_me_stored(session: AsyncSession):
    """create_user_tokens stores the remember_me flag on the RefreshToken row."""
    user = _active_user("remember@example.com")
    session.add(user)
    await session.commit()
    await session.refresh(user)

    _, raw_refresh = await create_user_tokens(user, session, remember_me=True)
    await session.commit()

    result = await session.execute(
        select(RefreshToken).where(
            RefreshToken.token_hash == hash_token(raw_refresh)  # pyright: ignore[reportArgumentType]
        )
    )
    assert result.scalar_one().remember_me is True


# ── refresh_user_tokens ──────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_refresh_user_tokens_rotates_token(session: AsyncSession):
    """refresh_user_tokens deletes the consumed row and issues a fresh pair."""
    user = _active_user("rotate@example.com")
    session.add(user)
    await session.commit()
    await session.refresh(user)

    _, old_raw = await create_user_tokens(user, session)
    await session.commit()

    new_access, new_raw, _ = await refresh_user_tokens(old_raw, session)
    await session.commit()

    assert isinstance(new_access, str) and new_access
    assert isinstance(new_raw, str) and new_raw != old_raw

    old_result = await session.execute(
        select(RefreshToken).where(
            RefreshToken.token_hash == hash_token(old_raw)  # pyright: ignore[reportArgumentType]
        )
    )
    assert old_result.scalar_one_or_none() is None


@pytest.mark.asyncio
@patch(
    "rs_shared.services.auth.session._nuke_user_refresh_tokens", new_callable=AsyncMock
)
async def test_refresh_user_tokens_single_use(
    _mock_nuke: AsyncMock,
    session: AsyncSession,
):
    """A consumed refresh token cannot be reused — second rotation raises
    InvalidCredentialsError."""
    user = _active_user("singleuse@example.com")
    session.add(user)
    await session.commit()
    await session.refresh(user)

    _, old_raw = await create_user_tokens(user, session)
    await session.commit()

    await refresh_user_tokens(old_raw, session)
    await session.commit()

    with pytest.raises(InvalidCredentialsError):
        await refresh_user_tokens(old_raw, session)


@pytest.mark.asyncio
async def test_refresh_user_tokens_carries_remember_me(session: AsyncSession):
    """refresh_user_tokens propagates remember_me from the old token to the new one."""
    user = _active_user("rememberrotate@example.com")
    session.add(user)
    await session.commit()
    await session.refresh(user)

    _, old_raw = await create_user_tokens(user, session, remember_me=True)
    await session.commit()

    _, new_raw, remember_me = await refresh_user_tokens(old_raw, session)
    await session.commit()

    assert remember_me is True
    result = await session.execute(
        select(RefreshToken).where(
            RefreshToken.token_hash == hash_token(new_raw)  # pyright: ignore[reportArgumentType]
        )
    )
    assert result.scalar_one().remember_me is True


@pytest.mark.asyncio
async def test_mfa_verified_session_keeps_the_flag_across_rotation(
    session: AsyncSession,
):
    """The second factor is a property of the session: rotation carries it."""
    user = _active_user("mfarotate@example.com")
    session.add(user)
    await session.commit()
    await session.refresh(user)
    session.add(
        UserMfa(
            user_id=user.id,
            secret_encrypted="ct",
            enabled_at=datetime.now(timezone.utc),
        )
    )
    access, old_raw = await create_user_tokens(user, session, mfa_verified=True)
    await session.commit()
    assert (decode_access_token(access) or {})["mfa"] is True

    new_access, new_raw, _ = await refresh_user_tokens(old_raw, session)
    await session.commit()

    assert (decode_access_token(new_access) or {})["mfa"] is True
    row = (
        await session.execute(
            select(RefreshToken).where(
                RefreshToken.token_hash == hash_token(new_raw)  # pyright: ignore[reportArgumentType]
            )
        )
    ).scalar_one()
    assert row.mfa_verified is True


@pytest.mark.asyncio
@patch("rs_shared.services.auth.session._delete_refresh_token", new_callable=AsyncMock)
async def test_refresh_refuses_unverified_session_of_mfa_user(
    mock_delete: AsyncMock, session: AsyncSession
):
    """A password-only session that outlived the enrolment can't be renewed."""
    user = _active_user("mfastale@example.com")
    session.add(user)
    await session.commit()
    await session.refresh(user)
    _, raw = await create_user_tokens(user, session)  # not MFA-verified
    session.add(
        UserMfa(
            user_id=user.id,
            secret_encrypted="ct",
            enabled_at=datetime.now(timezone.utc),
        )
    )
    await session.commit()

    with pytest.raises(InvalidCredentialsError):
        await refresh_user_tokens(raw, session)
    mock_delete.assert_awaited_once()


@pytest.mark.asyncio
async def test_refresh_user_tokens_invalid_token(session: AsyncSession):
    """refresh_user_tokens raises InvalidCredentialsError for an unknown token."""
    with pytest.raises(InvalidCredentialsError):
        await refresh_user_tokens("not-a-real-token", session)


@pytest.mark.asyncio
@patch("rs_shared.services.auth.session._delete_refresh_token", new_callable=AsyncMock)
async def test_refresh_user_tokens_expired_token(
    mock_delete: AsyncMock,
    session: AsyncSession,
):
    """refresh_user_tokens rejects an expired token and triggers its deletion.

    _delete_refresh_token is patched for the same reason as _mock_lockout_db_writes
    in conftest: it opens its own async_session which is bound to the base DATABASE_URL
    at import time, so in -n auto parallel runs it would write to the wrong worker DB.
    We verify the correct deletion call instead of querying the row absence.
    """
    user = _active_user("expired@example.com")
    session.add(user)
    await session.commit()
    await session.refresh(user)

    raw_token = "test-expired-raw-token"
    db_token = RefreshToken(
        token_hash=hash_token(raw_token),
        user_id=user.id,
        expires_at=datetime.now(timezone.utc) - timedelta(hours=1),
        remember_me=False,
    )
    session.add(db_token)
    await session.commit()
    await session.refresh(db_token)

    with pytest.raises(InvalidCredentialsError):
        await refresh_user_tokens(raw_token, session)

    mock_delete.assert_awaited_once_with(db_token.id)


# ── logout_user ──────────────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_logout_user_deletes_refresh_token(session: AsyncSession):
    """logout_user removes the refresh token row so the session cannot be reused."""
    user = _active_user("logout@example.com")
    session.add(user)
    await session.commit()
    await session.refresh(user)

    _, raw = await create_user_tokens(user, session)
    await session.commit()

    await logout_user(raw, session)
    await session.commit()

    result = await session.execute(
        select(RefreshToken).where(
            RefreshToken.token_hash == hash_token(raw)  # pyright: ignore[reportArgumentType]
        )
    )
    assert result.scalar_one_or_none() is None


@pytest.mark.asyncio
async def test_logout_user_noop_for_unknown_token(session: AsyncSession):
    """logout_user does not raise when the token is not in the database."""
    await logout_user("not-a-real-token", session)


@pytest.mark.asyncio
async def test_logout_user_noop_for_none(session: AsyncSession):
    """logout_user does not raise when passed None."""
    await logout_user(None, session)


# ── replay detection ─────────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_refresh_records_used_hash(session: AsyncSession):
    """After rotation the consumed token hash is written to UsedRefreshToken."""
    user = _active_user("usedrecord@example.com")
    session.add(user)
    await session.commit()
    await session.refresh(user)

    _, old_raw = await create_user_tokens(user, session)
    await session.commit()

    old_hash = hash_token(old_raw)
    await refresh_user_tokens(old_raw, session)
    await session.commit()

    result = await session.execute(
        select(UsedRefreshToken).where(
            UsedRefreshToken.token_hash == old_hash  # pyright: ignore[reportArgumentType]
        )
    )
    used = result.scalar_one_or_none()
    assert used is not None
    assert used.user_id == user.id


@pytest.mark.asyncio
@patch(
    "rs_shared.services.auth.session._nuke_user_refresh_tokens", new_callable=AsyncMock
)
async def test_refresh_replay_detected_nukes_sessions(
    mock_nuke: AsyncMock,
    session: AsyncSession,
):
    """Presenting a previously-consumed token triggers session nuke + 401.

    _nuke_user_refresh_tokens is patched for the same reason as _delete_refresh_token
    in the expired-token test: it opens its own async_session bound to the base
    DATABASE_URL, which is wrong in -n auto parallel runs.
    """
    user = _active_user("replay@example.com")
    session.add(user)
    await session.commit()
    await session.refresh(user)

    raw_token = "replay-raw-token"
    used = UsedRefreshToken(
        token_hash=hash_token(raw_token),
        user_id=user.id,
        expires_at=datetime.now(timezone.utc) + timedelta(days=7),
    )
    session.add(used)
    await session.commit()

    with pytest.raises(InvalidCredentialsError):
        await refresh_user_tokens(raw_token, session)

    mock_nuke.assert_awaited_once_with(user.id)


@pytest.mark.asyncio
@patch(
    "rs_shared.services.auth.session._nuke_user_refresh_tokens", new_callable=AsyncMock
)
async def test_refresh_expired_used_hash_no_nuke(
    mock_nuke: AsyncMock,
    session: AsyncSession,
):
    """An expired UsedRefreshToken record does not trigger replay detection."""
    user = _active_user("expiredused@example.com")
    session.add(user)
    await session.commit()
    await session.refresh(user)

    raw_token = "expired-used-raw-token"
    used = UsedRefreshToken(
        token_hash=hash_token(raw_token),
        user_id=user.id,
        expires_at=datetime.now(timezone.utc) - timedelta(hours=1),
    )
    session.add(used)
    await session.commit()

    with pytest.raises(InvalidCredentialsError):
        await refresh_user_tokens(raw_token, session)

    mock_nuke.assert_not_called()


@pytest.mark.asyncio
async def test_logout_records_used_hash(session: AsyncSession):
    """logout_user writes the token hash to UsedRefreshToken."""
    user = _active_user("logoutused@example.com")
    session.add(user)
    await session.commit()
    await session.refresh(user)

    _, raw = await create_user_tokens(user, session)
    await session.commit()

    token_hash = hash_token(raw)
    await logout_user(raw, session)
    await session.commit()

    result = await session.execute(
        select(UsedRefreshToken).where(
            UsedRefreshToken.token_hash == token_hash  # pyright: ignore[reportArgumentType]
        )
    )
    assert result.scalar_one_or_none() is not None


@pytest.mark.asyncio
@patch(
    "rs_shared.services.auth.session._nuke_user_refresh_tokens", new_callable=AsyncMock
)
async def test_replay_after_logout_nukes_sessions(
    mock_nuke: AsyncMock,
    session: AsyncSession,
):
    """A token re-presented after logout is treated as a replay — nukes sessions."""
    user = _active_user("replaylogout@example.com")
    session.add(user)
    await session.commit()
    await session.refresh(user)

    _, raw = await create_user_tokens(user, session)
    await session.commit()

    await logout_user(raw, session)
    await session.commit()

    with pytest.raises(InvalidCredentialsError):
        await refresh_user_tokens(raw, session)

    mock_nuke.assert_awaited_once_with(user.id)


# ── get_invite_by_hash ───────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_get_invite_by_hash_returns_matching_record(session: AsyncSession):
    """get_invite_by_hash finds the InviteToken row by its hashed token."""
    admin = User(
        email="invite-admin@example.com",
        hashed_password=get_password_hash("password"),
        role=UserRole.ADMIN,
        is_active=True,
    )
    session.add(admin)
    await session.commit()
    await session.refresh(admin)

    raw_token = "raw-invite-token"
    invite = InviteToken(
        token_hash=hash_token(raw_token),
        email="invitee@example.com",
        status=InviteTokenStatus.PENDING,
        created_by_admin_id=admin.id,
        expires_at=datetime.now(timezone.utc) + timedelta(hours=2),
    )
    session.add(invite)
    await session.commit()
    await session.refresh(invite)

    record = await get_invite_by_hash(raw_token, session)

    assert record is not None
    assert record.id == invite.id
    assert record.email == "invitee@example.com"


@pytest.mark.asyncio
async def test_get_invite_by_hash_returns_none_for_unknown_token(
    session: AsyncSession,
):
    """get_invite_by_hash returns None when no record matches the hash."""
    record = await get_invite_by_hash("not-a-real-invite-token", session)

    assert record is None


@pytest.mark.asyncio
async def test_replay_audit_row_survives_the_request_rollback(session: AsyncSession):
    """The replay raises inside transactional(), which rolls the request back;
    the nuke's own session must still commit the audit row and the delete.
    """
    user = _active_user("nuked@example.com")
    session.add(user)
    await session.commit()
    await session.refresh(user)
    # The rollback below expires every loaded object; keep the id as a plain int.
    user_id = user.id
    assert user_id is not None
    raw_token = "replayed-raw-token"
    session.add(
        UsedRefreshToken(
            token_hash=hash_token(raw_token),
            user_id=user_id,
            expires_at=datetime.now(timezone.utc) + timedelta(days=7),
        )
    )
    session.add(
        RefreshToken(
            token_hash="live-session",
            user_id=user_id,
            expires_at=datetime.now(timezone.utc) + timedelta(days=7),
        )
    )
    await session.commit()

    # The nuke opens its own session from the app factory; point it at the
    # per-run test DB.
    with (
        patch("rs_shared.core.infrastructure.database.async_session", TestSessionLocal),
        pytest.raises(InvalidCredentialsError),
    ):
        async with transactional(session):
            await refresh_user_tokens(raw_token, session)

    [row] = await audit_rows("user.session_replay")
    assert (row.target_type, row.target_id, row.actor_user_id) == (
        "User",
        user_id,
        None,
    )
    async with TestSessionLocal() as fresh:
        remaining = await fresh.execute(
            select(RefreshToken).where(RefreshToken.user_id == user_id)  # pyright: ignore[reportArgumentType]
        )
        assert remaining.scalars().all() == []


@pytest.mark.asyncio
async def test_replay_nuke_survives_a_failed_audit_write(session: AsyncSession):
    """Killing the stolen sessions must not depend on the audit row landing."""
    from rs_shared.services.auth.session import _nuke_user_refresh_tokens

    user = _active_user("nuke-noaudit@example.com")
    session.add(user)
    await session.commit()
    await session.refresh(user)
    user_id = user.id
    assert user_id is not None
    session.add(
        RefreshToken(
            token_hash="stolen-session",
            user_id=user_id,
            expires_at=datetime.now(timezone.utc) + timedelta(days=7),
        )
    )
    await session.commit()

    with (
        patch("rs_shared.core.infrastructure.database.async_session", TestSessionLocal),
        patch(
            "rs_shared.services.utils.audit.record_audit_event",
            new=AsyncMock(side_effect=RuntimeError("audit down")),
        ),
    ):
        await _nuke_user_refresh_tokens(user_id)

    async with TestSessionLocal() as fresh:
        remaining = await fresh.execute(
            select(RefreshToken).where(RefreshToken.user_id == user_id)  # pyright: ignore[reportArgumentType]
        )
        assert remaining.scalars().all() == []


# ── the per-user session lock (#1252) ────────────────────────────────────────


async def _user_with_tokens(email: str, *raws: str) -> int:
    async with TestSessionLocal() as s:
        user = _active_user(email)
        s.add(user)
        await s.flush()
        assert user.id is not None
        for raw in raws:
            s.add(
                RefreshToken(
                    token_hash=hash_token(raw),
                    user_id=user.id,
                    expires_at=datetime.now(timezone.utc) + timedelta(days=7),
                )
            )
        await s.commit()
        return user.id


async def _hashes(user_id: int) -> set[str]:
    async with TestSessionLocal() as s:
        rows = await s.execute(
            select(RefreshToken.token_hash).where(RefreshToken.user_id == user_id)  # pyright: ignore[reportArgumentType]
        )
        return set(rows.scalars())


@pytest.mark.asyncio
async def test_refresh_takes_the_session_lock_before_its_token_row(test_db):
    await _user_with_tokens("order-refresh@example.com", "raw-order")
    async with TestSessionLocal() as s:
        with recorded_sql() as sql:
            await refresh_user_tokens("raw-order", s)
        await s.commit()
    assert_session_lock_first(sql, "FOR SHARE")


@pytest.mark.asyncio
async def test_replay_nuke_removes_a_rotation_in_flight(test_db):
    """The stolen-token response must also catch a session rotating right now."""
    user_id = await _user_with_tokens("nuke-race@example.com", "raw-thief")
    with patch(
        "rs_shared.core.infrastructure.database.async_session", TestSessionLocal
    ):
        async with rotation_in_flight("raw-thief"):
            nuke = asyncio.create_task(_nuke_user_refresh_tokens(user_id))
            await wait_for_lock_waiter()
        await asyncio.wait_for(nuke, 5)
    assert await _hashes(user_id) == set()


@pytest.mark.asyncio
async def test_replay_nuke_takes_the_session_lock_first(test_db):
    user_id = await _user_with_tokens("nuke-order@example.com", "x")
    with (
        patch("rs_shared.core.infrastructure.database.async_session", TestSessionLocal),
        recorded_sql() as sql,
    ):
        await _nuke_user_refresh_tokens(user_id)
    assert "SET LOCAL lock_timeout = '5s'" in sql
    assert_session_lock_first(sql, "FOR NO KEY UPDATE")


@pytest.mark.asyncio
async def test_two_refreshes_of_one_token_one_rotates_the_other_is_refused(test_db):
    """Two tabs sharing a cookie: the loser waits on the token row, then finds
    it consumed (401), instead of a unique-violation 500 on usedrefreshtoken."""
    user_id = await _user_with_tokens("two-tabs@example.com", "raw-tab")
    async with rotation_in_flight("raw-tab") as new_raw:

        async def _second() -> None:
            async with TestSessionLocal() as s:
                await refresh_user_tokens("raw-tab", s)

        second = asyncio.create_task(_second())
        await wait_for_lock_waiter()
    with pytest.raises(InvalidCredentialsError):
        await asyncio.wait_for(second, 5)
    assert await _hashes(user_id) == {hash_token(new_raw)}


@pytest.mark.asyncio
async def test_deleting_the_user_during_a_refresh_waits_and_cascades(test_db):
    """Account deletion locks the user row and then cascades to refreshtoken:
    the same order as the refresh, so it waits instead of deadlocking."""
    user_id = await _user_with_tokens("delete-race@example.com", "raw-del")

    async def _delete_user() -> None:
        async with TestSessionLocal() as s:
            user = await s.get(User, user_id)
            await s.delete(user)
            await s.commit()

    async with rotation_in_flight("raw-del"):
        deletion = asyncio.create_task(_delete_user())
        await wait_for_lock_waiter()
    await asyncio.wait_for(deletion, 5)
    assert await _hashes(user_id) == set()


def _pausing_after_first_delete(
    session: AsyncSession, deleted: asyncio.Event, go: asyncio.Event
):
    """Make ``session`` stop right after its first DELETE, holding that row."""
    real_execute = session.execute

    async def execute(stmt, *args, **kwargs):
        result = await real_execute(stmt, *args, **kwargs)
        if getattr(stmt, "is_delete", False) and not deleted.is_set():
            deleted.set()
            await go.wait()
        return result

    session.execute = execute  # type: ignore[method-assign]


@pytest.mark.asyncio
async def test_logout_and_a_refresh_of_the_same_token_do_not_deadlock(test_db):
    """Two tabs: one logs out while the other refreshes the shared cookie. Both
    consume the token row before recording its hash in usedrefreshtoken; in
    opposite orders they deadlock (#1256 review, M1)."""
    user_id = await _user_with_tokens("logout-refresh@example.com", "raw-shared")
    deleted, go = asyncio.Event(), asyncio.Event()
    outcome: dict[str, str] = {}

    async def _refresh() -> None:
        async with TestSessionLocal() as s:
            _pausing_after_first_delete(s, deleted, go)
            await refresh_user_tokens("raw-shared", s)
            await s.commit()
            outcome["refresh"] = "rotated"

    async def _logout() -> None:
        async with TestSessionLocal() as s:
            await logout_user("raw-shared", s)
            await s.commit()
            outcome["logout"] = "done"

    refresh = asyncio.create_task(_refresh())
    await asyncio.wait_for(deleted.wait(), 5)  # the refresh holds the token row
    logout = asyncio.create_task(_logout())
    await wait_for_lock_waiter()  # the logout waits on that row
    go.set()
    await asyncio.wait_for(asyncio.gather(refresh, logout), 10)

    # The refresh got there first; the logout found the row consumed.
    assert outcome == {"refresh": "rotated", "logout": "done"}
    assert len(await _hashes(user_id)) == 1


@pytest.mark.asyncio
async def test_logout_and_deleting_the_user_do_not_deadlock(test_db):
    """Account deletion locks the user row, then cascades to refreshtoken. A
    logout holding its token row while waiting on the user row (its
    usedrefreshtoken FK check) would close a cycle: logout locks the user row
    first, like every other session flow."""
    user_id = await _user_with_tokens("logout-delete@example.com", "raw-out")
    deleted, go = asyncio.Event(), asyncio.Event()

    async def _logout() -> None:
        async with TestSessionLocal() as s:
            _pausing_after_first_delete(s, deleted, go)
            await logout_user("raw-out", s)
            await s.commit()

    async def _delete_user() -> None:
        async with TestSessionLocal() as s:
            await s.delete(await s.get(User, user_id))
            await s.commit()

    logout = asyncio.create_task(_logout())
    await asyncio.wait_for(deleted.wait(), 5)  # the logout holds its token row
    deletion = asyncio.create_task(_delete_user())
    await wait_for_lock_waiter()
    go.set()
    await asyncio.wait_for(asyncio.gather(logout, deletion), 10)
    assert await _hashes(user_id) == set()


@pytest.mark.asyncio
async def test_logout_takes_the_session_lock_before_its_token_row(test_db):
    await _user_with_tokens("logout-order@example.com", "raw-order-out")
    async with TestSessionLocal() as s:
        with recorded_sql() as sql:
            await logout_user("raw-order-out", s)
            await s.commit()
    assert_session_lock_first(sql, "FOR SHARE")


@pytest.mark.asyncio
async def test_replay_refused_with_401_when_the_nuke_cannot_get_the_lock(
    test_db, caplog
):
    """A long transaction holding the user row stalls the nuke past its
    lock_timeout: the replayed refresh still fails as a 401, never a 500 or a
    token, and the failure is logged at error level."""
    user_id = await _user_with_tokens("nuke-timeout@example.com", "raw-live")
    async with TestSessionLocal() as s:
        s.add(
            UsedRefreshToken(
                token_hash=hash_token("raw-replayed"),
                user_id=user_id,
                expires_at=datetime.now(timezone.utc) + timedelta(days=1),
            )
        )
        await s.commit()

    with (
        patch("rs_shared.core.infrastructure.database.async_session", TestSessionLocal),
        patch("rs_shared.services.auth.session._NUKE_LOCK_TIMEOUT", "100ms"),
    ):
        async with TestSessionLocal() as holder:
            await lock_user_sessions(holder, user_id)
            async with TestSessionLocal() as s:
                with pytest.raises(InvalidCredentialsError):
                    await asyncio.wait_for(refresh_user_tokens("raw-replayed", s), 5)
            await holder.rollback()

    [record] = [
        r for r in caplog.records if r.msg == "refresh_token_replay_nuke_failed"
    ]
    assert record.levelname == "ERROR"
    assert await _hashes(user_id) == {hash_token("raw-live")}  # the nuke didn't run
