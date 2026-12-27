"""API tests for /auth/me/password (Sprint 11 / #608)."""

import asyncio
from datetime import datetime, timedelta, timezone

import pyotp
import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import select as sa_select
from sqlalchemy.ext.asyncio import AsyncSession

from rs_api.infrastructure.dependencies import get_current_user
from rs_api.main import app
from rs_shared.core.infrastructure.database import get_session
from rs_shared.core.infrastructure.security import (
    encrypt_mfa_secret,
    get_password_hash,
    hash_token,
    is_password_valid,
)
from rs_shared.enums import UserRole
from rs_shared.models import RefreshToken, User, UserMfa
from tests.conftest import (
    TestSessionLocal,
    assert_session_lock_first,
    pausing_after_session_lock,
    recorded_sql,
    refresh_blocked_behind_the_lock,
    rotation_in_flight,
    wait_for_lock_waiter,
)


async def _override_session():
    async with TestSessionLocal() as session:
        yield session


def _override_user(user: User):
    async def _resolver() -> User:
        return user

    app.dependency_overrides[get_current_user] = _resolver


# Re-applied per-test because shared fixtures elsewhere in the suite call
# ``app.dependency_overrides.clear()`` on teardown, which would wipe a
# module-level assignment and route subsequent requests through the
# production engine.
@pytest.fixture(autouse=True)
def _isolate():
    app.dependency_overrides[get_session] = _override_session
    yield
    app.dependency_overrides.pop(get_session, None)
    app.dependency_overrides.pop(get_current_user, None)


async def _client() -> AsyncClient:
    return AsyncClient(transport=ASGITransport(app=app), base_url="http://test")


async def _make_user(
    session: AsyncSession,
    email: str,
    role: UserRole = UserRole.CANDIDATE,
) -> User:
    user = User(
        email=email,
        hashed_password=get_password_hash("Original1!"),  # pragma: allowlist secret
        role=role,
        is_active=True,
    )
    session.add(user)
    await session.commit()
    await session.refresh(user)
    return user


@pytest.mark.asyncio
async def test_change_password_success_for_candidate(test_db):
    async with TestSessionLocal() as session:
        user = await _make_user(session, "ok-cand@test.com")
    _override_user(user)

    async with await _client() as client:
        resp = await client.post(
            "/auth/me/password",
            json={
                "current_password": "Original1!",  # pragma: allowlist secret
                "new_password": "RotatedAA1!",  # pragma: allowlist secret
            },
        )
    assert resp.status_code == 204

    async with TestSessionLocal() as session:
        from sqlmodel import select

        refreshed = (
            await session.execute(
                select(User).where(User.email == "ok-cand@test.com")  # type: ignore[arg-type]
            )
        ).scalar_one()
        assert is_password_valid(
            "RotatedAA1!",  # pragma: allowlist secret
            refreshed.hashed_password,
        )


@pytest.mark.asyncio
async def test_change_password_rejects_wrong_current_with_401(test_db):
    async with TestSessionLocal() as session:
        user = await _make_user(session, "wrong-cur@test.com")
    _override_user(user)

    async with await _client() as client:
        resp = await client.post(
            "/auth/me/password",
            json={
                "current_password": "WrongCurrent1!",  # pragma: allowlist secret
                "new_password": "ReplaceAA1!",  # pragma: allowlist secret
            },
        )
    assert resp.status_code == 401
    assert resp.json()["detail"] == "current_password_incorrect"


@pytest.mark.asyncio
async def test_change_password_rejects_weak_new_with_422(test_db):
    async with TestSessionLocal() as session:
        user = await _make_user(session, "weak@test.com")
    _override_user(user)

    async with await _client() as client:
        resp = await client.post(
            "/auth/me/password",
            json={
                "current_password": "Original1!",  # pragma: allowlist secret
                "new_password": "short",  # pragma: allowlist secret
            },
        )
    assert resp.status_code == 422


@pytest.mark.asyncio
async def test_change_password_revokes_other_sessions(test_db):
    """Sending the current session's refresh cookie keeps that row;
    all other refresh-token rows are deleted (#641)."""
    async with TestSessionLocal() as session:
        user = await _make_user(session, "rotate@test.com")
        raw_keep = "refresh-keep-this-one"
        raw_revoke = "refresh-revoke-this-one"
        session.add_all(
            [
                RefreshToken(
                    token_hash=hash_token(raw_keep),
                    user_id=user.id,
                    expires_at=datetime.now(timezone.utc) + timedelta(days=7),
                ),
                RefreshToken(
                    token_hash=hash_token(raw_revoke),
                    user_id=user.id,
                    expires_at=datetime.now(timezone.utc) + timedelta(days=7),
                ),
            ]
        )
        await session.commit()

    _override_user(user)

    async with await _client() as client:
        client.cookies.set("refresh_token", raw_keep)
        resp = await client.post(
            "/auth/me/password",
            json={
                "current_password": "Original1!",  # pragma: allowlist secret
                "new_password": "Rotated1!",  # pragma: allowlist secret
            },
        )
    assert resp.status_code == 204

    async with TestSessionLocal() as session:
        from sqlmodel import select

        tokens = (
            (
                await session.execute(
                    select(RefreshToken).where(RefreshToken.user_id == user.id)  # type: ignore[arg-type]
                )
            )
            .scalars()
            .all()
        )
        # Only the current session's row must survive; the other is deleted.
        assert len(tokens) == 1
        assert tokens[0].token_hash == hash_token(raw_keep)


@pytest.mark.asyncio
async def test_change_password_works_for_admin(test_db):
    """Role-agnostic endpoint — admin sessions can change their own password."""
    async with TestSessionLocal() as session:
        admin = await _make_user(session, "admin@test.com", role=UserRole.ADMIN)
    _override_user(admin)

    async with await _client() as client:
        resp = await client.post(
            "/auth/me/password",
            json={
                "current_password": "Original1!",  # pragma: allowlist secret
                "new_password": "AdminPass1!",  # pragma: allowlist secret
            },
        )
    assert resp.status_code == 204


# --- The per-user session lock (#1252): another device's refresh in flight
# must not outlive the change, whichever reaches the DB first.


async def _two_devices(email: str) -> User:
    async with TestSessionLocal() as session:
        user = await _make_user(session, email)
        for raw in ("raw-me", "raw-other"):
            session.add(
                RefreshToken(
                    token_hash=hash_token(raw),
                    user_id=user.id,  # type: ignore[arg-type]
                    expires_at=datetime.now(timezone.utc) + timedelta(days=7),
                )
            )
        await session.commit()
    _override_user(user)
    return user


async def _change(mfa_code: str | None = None):
    body = {
        "current_password": "Original1!",  # pragma: allowlist secret
        "new_password": "Rotated1!",  # pragma: allowlist secret
    }
    if mfa_code is not None:
        body["mfa_code"] = mfa_code
    async with await _client() as client:
        client.cookies.set("refresh_token", "raw-me")
        return await client.post("/auth/me/password", json=body)


async def _with_mfa(user_id: int) -> str:
    """Turn MFA on for the user; returns the TOTP secret."""
    secret = pyotp.random_base32()
    async with TestSessionLocal() as session:
        session.add(
            UserMfa(
                user_id=user_id,
                secret_encrypted=encrypt_mfa_secret(secret),
                enabled_at=datetime.now(timezone.utc),
            )
        )
        await session.commit()
    return secret


async def _hashes(user_id: int) -> set[str]:
    async with TestSessionLocal() as session:
        rows = await session.execute(
            sa_select(RefreshToken.token_hash).where(
                RefreshToken.user_id == user_id  # type: ignore[arg-type]
            )
        )
        return set(rows.scalars())


@pytest.mark.asyncio
async def test_change_password_removes_a_rotation_in_flight(test_db):
    user = await _two_devices("inflight-change@test.com")
    async with rotation_in_flight("raw-other") as new_raw:
        task = asyncio.create_task(_change())
        await wait_for_lock_waiter()
    resp = await asyncio.wait_for(task, 10)
    assert resp.status_code == 204
    assert await _hashes(user.id) == {hash_token("raw-me")}  # type: ignore[arg-type]
    assert hash_token(new_raw) not in await _hashes(user.id)  # type: ignore[arg-type]


@pytest.mark.asyncio
async def test_change_password_refuses_a_rotation_behind_it(test_db):
    user = await _two_devices("behind-change@test.com")
    out: dict = {}

    async def _dep():
        async with pausing_after_session_lock(
            refresh_blocked_behind_the_lock("raw-other", out)
        ) as session:
            yield session

    app.dependency_overrides[get_session] = _dep
    resp = await _change()
    await asyncio.wait_for(out["task"], 5)
    assert resp.status_code == 204
    assert out["result"] == "refused"
    assert await _hashes(user.id) == {hash_token("raw-me")}  # type: ignore[arg-type]


@pytest.mark.asyncio
async def test_change_password_takes_the_session_lock_first(test_db):
    await _two_devices("order-change@test.com")
    with recorded_sql() as sql:
        resp = await _change()
    assert resp.status_code == 204
    assert_session_lock_first(sql, "FOR NO KEY UPDATE")


# --- A user with MFA on (every enrolled admin) must also give a current code.


@pytest.mark.asyncio
async def test_change_password_with_mfa_requires_a_code(test_db):
    user = await _two_devices("mfa-none-change@test.com")
    await _with_mfa(user.id)  # type: ignore[arg-type]

    resp = await _change()
    assert resp.status_code == 401
    assert resp.json()["detail"] == "invalid_mfa_code"
    assert await _hashes(user.id) == {hash_token("raw-me"), hash_token("raw-other")}  # type: ignore[arg-type]


@pytest.mark.asyncio
async def test_change_password_with_mfa_and_a_current_code(test_db):
    user = await _two_devices("mfa-ok-change@test.com")
    secret = await _with_mfa(user.id)  # type: ignore[arg-type]

    resp = await _change(pyotp.TOTP(secret).now())
    assert resp.status_code == 204
    assert await _hashes(user.id) == {hash_token("raw-me")}  # type: ignore[arg-type]


@pytest.mark.asyncio
async def test_change_password_with_mfa_locked_answers_429(test_db):
    user = await _two_devices("mfa-locked-change@test.com")
    secret = await _with_mfa(user.id)  # type: ignore[arg-type]
    async with TestSessionLocal() as session:
        mfa = await session.get(UserMfa, user.id)
        assert mfa is not None
        mfa.locked_until = datetime.now(timezone.utc) + timedelta(minutes=10)
        await session.commit()

    resp = await _change(pyotp.TOTP(secret).now())
    assert resp.status_code == 429
    assert resp.json()["detail"] == "mfa_locked"
    assert int(resp.headers["Retry-After"]) > 0


@pytest.mark.asyncio
async def test_change_password_with_mfa_takes_the_session_lock_first(test_db):
    """Claiming the code's step locks user_mfa: that must follow the user lock."""
    user = await _two_devices("mfa-order-change@test.com")
    secret = await _with_mfa(user.id)  # type: ignore[arg-type]
    with recorded_sql() as sql:
        resp = await _change(pyotp.TOTP(secret).now())
    assert resp.status_code == 204
    assert_session_lock_first(sql, "FOR NO KEY UPDATE")
