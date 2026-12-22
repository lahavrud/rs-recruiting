"""API tests for /auth/sessions endpoints (#645)."""

import itertools
from datetime import datetime, timedelta, timezone

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from rs_api.infrastructure.dependencies import get_current_user
from rs_api.main import app
from rs_shared.core.infrastructure.database import get_session
from rs_shared.core.infrastructure.security import get_password_hash, hash_token
from rs_shared.enums import UserRole
from rs_shared.models import RefreshToken, UsedRefreshToken, User
from tests.conftest import TestSessionLocal, audit_rows


async def _override_session():
    async with TestSessionLocal() as session:
        yield session


@pytest.fixture(autouse=True)
def _install_session_override():
    app.dependency_overrides[get_session] = _override_session
    yield
    app.dependency_overrides.pop(get_session, None)


@pytest.fixture(autouse=True)
def _clear_user_override():
    yield
    app.dependency_overrides.pop(get_current_user, None)


async def _seed_user(session: AsyncSession, email: str = "sess@test.com") -> User:
    user = User(
        email=email,
        hashed_password=get_password_hash("Secret1!"),  # pragma: allowlist secret
        role=UserRole.CANDIDATE,
        is_active=True,
    )
    session.add(user)
    await session.commit()
    await session.refresh(user)
    return user


def _override_user(user: User) -> None:
    async def _resolver() -> User:
        return user

    app.dependency_overrides[get_current_user] = _resolver


_counter = itertools.count()


async def _add_token(
    session: AsyncSession,
    user_id: int,
    *,
    expired: bool = False,
    user_agent: str | None = None,
    raw: str | None = None,
) -> RefreshToken:
    delta = timedelta(days=-1) if expired else timedelta(days=7)
    token = RefreshToken(
        token_hash=hash_token(raw) if raw else f"hash-{user_id}-{next(_counter)}",
        user_id=user_id,
        expires_at=datetime.now(timezone.utc) + delta,
        user_agent=user_agent,
    )
    session.add(token)
    await session.commit()
    await session.refresh(token)
    return token


async def _client() -> AsyncClient:
    return AsyncClient(transport=ASGITransport(app=app), base_url="http://test")


@pytest.mark.asyncio
async def test_list_sessions_empty(test_db):
    async with TestSessionLocal() as session:
        user = await _seed_user(session)
        _override_user(user)

    async with await _client() as client:
        resp = await client.get("/auth/sessions")
    assert resp.status_code == 200
    assert resp.json() == []


@pytest.mark.asyncio
async def test_list_sessions_returns_active_tokens(test_db):
    ua = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/120"
    async with TestSessionLocal() as session:
        user = await _seed_user(session, "list@test.com")
        token = await _add_token(session, user.id, user_agent=ua)  # type: ignore[arg-type]
        _override_user(user)

    async with await _client() as client:
        resp = await client.get("/auth/sessions")
    assert resp.status_code == 200
    body = resp.json()
    assert len(body) == 1
    assert body[0]["id"] == token.id
    assert body[0]["user_agent"] == ua


@pytest.mark.asyncio
async def test_list_sessions_user_agent_null(test_db):
    async with TestSessionLocal() as session:
        user = await _seed_user(session, "null-ua@test.com")
        await _add_token(session, user.id)  # type: ignore[arg-type]
        _override_user(user)

    async with await _client() as client:
        resp = await client.get("/auth/sessions")
    assert resp.status_code == 200
    assert resp.json()[0]["user_agent"] is None


@pytest.mark.asyncio
async def test_list_sessions_excludes_expired(test_db):
    async with TestSessionLocal() as session:
        user = await _seed_user(session, "expired@test.com")
        await _add_token(session, user.id, expired=True)  # type: ignore[arg-type]
        _override_user(user)

    async with await _client() as client:
        resp = await client.get("/auth/sessions")
    assert resp.status_code == 200
    assert resp.json() == []


@pytest.mark.asyncio
async def test_revoke_session_success(test_db):
    async with TestSessionLocal() as session:
        user = await _seed_user(session, "revoke@test.com")
        token = await _add_token(session, user.id)  # type: ignore[arg-type]
        token_id = token.id
        token_hash = token.token_hash
        _override_user(user)

    async with await _client() as client:
        resp = await client.delete(f"/auth/sessions/{token_id}")
    assert resp.status_code == 204

    async with TestSessionLocal() as session:
        remaining = await session.get(RefreshToken, token_id)
        assert remaining is None

        # Explicit revocation deletes the row directly without adding to
        # UsedRefreshToken — this avoids the replay-nuke path being triggered
        # if the revoked browser tries to refresh, which would log out other
        # sessions for the same user.
        used = (
            await session.execute(
                __import__("sqlalchemy")
                .select(UsedRefreshToken)
                .where(UsedRefreshToken.token_hash == token_hash)
            )
        ).scalar_one_or_none()
        assert used is None

    [row] = await audit_rows("user.session_revoke")
    assert (row.target_id, row.actor_user_id) == (user.id, user.id)
    assert row.detail == f"session_id={token_id}"


@pytest.mark.asyncio
async def test_revoke_session_not_found(test_db):
    async with TestSessionLocal() as session:
        user = await _seed_user(session, "notfound@test.com")
        _override_user(user)

    async with await _client() as client:
        resp = await client.delete("/auth/sessions/99999")
    assert resp.status_code == 404
    assert await audit_rows("user.session_revoke") == []


@pytest.mark.asyncio
async def test_revoke_session_wrong_user(test_db):
    """Trying to revoke another user's session returns 404 (not 403)."""
    async with TestSessionLocal() as session:
        owner = await _seed_user(session, "owner@test.com")
        attacker = await _seed_user(session, "attacker@test.com")
        token = await _add_token(session, owner.id)  # type: ignore[arg-type]
        _override_user(attacker)

    async with await _client() as client:
        resp = await client.delete(f"/auth/sessions/{token.id}")
    assert resp.status_code == 404


@pytest.mark.asyncio
async def test_revoke_all_sessions(test_db):
    async with TestSessionLocal() as session:
        user = await _seed_user(session, "revokeall@test.com")
        t1 = await _add_token(session, user.id)  # type: ignore[arg-type]
        t2 = await _add_token(session, user.id)  # type: ignore[arg-type]
        _override_user(user)

    async with await _client() as client:
        resp = await client.delete("/auth/sessions")
    assert resp.status_code == 204

    async with TestSessionLocal() as session:
        for tid in (t1.id, t2.id):
            assert await session.get(RefreshToken, tid) is None

    [row] = await audit_rows("user.session_revoke_all")
    assert (row.target_id, row.actor_user_id, row.detail) == (
        user.id,
        user.id,
        "count=2",
    )


def _cookie(raw: str) -> dict[str, str]:
    return {"Cookie": f"refresh_token={raw}"}


@pytest.mark.asyncio
async def test_list_marks_only_cookie_session_current_and_is_no_store(test_db):
    async with TestSessionLocal() as session:
        user = await _seed_user(session, "cur@test.com")
        other_user = await _seed_user(session, "cur2@test.com")
        mine = await _add_token(session, user.id, raw="raw-mine")  # type: ignore[arg-type]
        await _add_token(session, user.id)  # type: ignore[arg-type]
        _override_user(user)

    async with await _client() as client:
        resp = await client.get("/auth/sessions", headers=_cookie("raw-mine"))
        nocookie = await client.get("/auth/sessions")
        foreign = await client.get("/auth/sessions", headers=_cookie("raw-unknown"))
    assert resp.headers["cache-control"] == "no-store"
    assert [s["id"] for s in resp.json() if s["is_current"]] == [mine.id]
    assert not any(s["is_current"] for s in nocookie.json())
    assert not any(s["is_current"] for s in foreign.json())
    assert other_user.id != user.id


@pytest.mark.asyncio
async def test_legacy_api_alias_still_served_no_store(test_db):
    async with TestSessionLocal() as session:
        user = await _seed_user(session, "alias@test.com")
        token = await _add_token(session, user.id)  # type: ignore[arg-type]
        _override_user(user)

    async with await _client() as client:
        listed = await client.get("/api/auth/sessions")
        others = await client.delete("/api/auth/sessions/others")
        revoked = await client.delete(f"/api/auth/sessions/{token.id}")
    assert listed.status_code == 200
    assert listed.headers["cache-control"] == "no-store"
    assert others.status_code == 409  # no cookie on the legacy path
    assert revoked.status_code == 204
    assert revoked.headers["cache-control"] == "no-store"


@pytest.mark.asyncio
async def test_revoke_others_keeps_current_and_other_users(test_db):
    async with TestSessionLocal() as session:
        user = await _seed_user(session, "others@test.com")
        stranger = await _seed_user(session, "stranger@test.com")
        mine = await _add_token(session, user.id, raw="raw-me")  # type: ignore[arg-type]
        await _add_token(session, user.id)  # type: ignore[arg-type]
        await _add_token(session, user.id)  # type: ignore[arg-type]
        theirs = await _add_token(session, stranger.id)  # type: ignore[arg-type]
        _override_user(user)

    async with await _client() as client:
        resp = await client.delete("/auth/sessions/others", headers=_cookie("raw-me"))
    assert resp.status_code == 204
    assert resp.headers["cache-control"] == "no-store"

    async with TestSessionLocal() as session:
        assert await session.get(RefreshToken, mine.id) is not None
        assert await session.get(RefreshToken, theirs.id) is not None
        left = (
            (
                await session.execute(
                    select(RefreshToken).where(RefreshToken.user_id == user.id)
                )
            )
            .scalars()
            .all()
        )
        assert [t.id for t in left] == [mine.id]
    [row] = await audit_rows("user.session_revoke_others")
    assert row.detail == "count=2"


@pytest.mark.asyncio
@pytest.mark.parametrize("cookie", [None, "raw-unknown", "raw-of-stranger"])
async def test_revoke_others_unknown_current_session_deletes_nothing(test_db, cookie):
    async with TestSessionLocal() as session:
        user = await _seed_user(session, "unk@test.com")
        stranger = await _seed_user(session, "unk2@test.com")
        await _add_token(session, user.id)  # type: ignore[arg-type]
        await _add_token(session, user.id)  # type: ignore[arg-type]
        await _add_token(session, stranger.id, raw="raw-of-stranger")  # type: ignore[arg-type]
        _override_user(user)

    async with await _client() as client:
        resp = await client.delete(
            "/auth/sessions/others", headers=_cookie(cookie) if cookie else {}
        )
    assert resp.status_code == 409
    assert resp.json()["detail"] == "current_session_unknown"
    async with TestSessionLocal() as session:
        count = len(
            (
                await session.execute(
                    select(RefreshToken).where(RefreshToken.user_id == user.id)
                )
            )
            .scalars()
            .all()
        )
    assert count == 2
    assert await audit_rows("user.session_revoke_others") == []


@pytest.mark.asyncio
async def test_revoking_current_row_clears_cookie_other_row_does_not(test_db):
    async with TestSessionLocal() as session:
        user = await _seed_user(session, "clr@test.com")
        mine = await _add_token(session, user.id, raw="raw-clr")  # type: ignore[arg-type]
        other = await _add_token(session, user.id)  # type: ignore[arg-type]
        _override_user(user)

    async with await _client() as client:
        r_other = await client.delete(
            f"/auth/sessions/{other.id}", headers=_cookie("raw-clr")
        )
        r_mine = await client.delete(
            f"/auth/sessions/{mine.id}", headers=_cookie("raw-clr")
        )
    assert "set-cookie" not in r_other.headers
    set_cookie = r_mine.headers["set-cookie"]
    assert set_cookie.startswith("refresh_token=") and "Path=/auth" in set_cookie
    assert "Max-Age=0" in set_cookie


def test_cookie_readers_live_under_cookie_path():
    """The refresh cookie is Path=/auth: a route that reads it elsewhere never
    receives it (this is how is_current was always false)."""
    import importlib
    import inspect
    import pkgutil

    from fastapi.routing import APIRoute

    import rs_api.api.auth as auth_pkg
    from rs_api.api.auth import login as login_mod

    assert 'path="/auth"' in inspect.getsource(login_mod._set_refresh_cookie)
    readers: list[str] = []
    for info in pkgutil.iter_modules(auth_pkg.__path__):
        router = getattr(
            importlib.import_module(f"{auth_pkg.__name__}.{info.name}"), "router", None
        )
        for r in getattr(router, "routes", []):
            if isinstance(r, APIRoute) and any(
                m in inspect.getsource(r.endpoint)
                for m in ("request.cookies", "_current_hash(")
            ):
                readers.append(r.path)
    assert "/auth/sessions" in readers and "/auth/refresh" in readers
    # Only the deprecated sessions alias may sit outside the cookie path.
    assert [p for p in readers if not p.startswith("/auth")] == [
        p for p in readers if p.startswith("/api/auth/sessions")
    ]
