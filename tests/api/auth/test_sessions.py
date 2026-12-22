"""API tests for /auth/sessions endpoints (#645)."""

import asyncio
import inspect
import itertools
from collections.abc import Iterator
from datetime import datetime, timedelta, timezone
from typing import Any

import pytest
from fastapi import APIRouter, Cookie, Depends, FastAPI, Request
from fastapi.dependencies.models import Dependant
from fastapi.routing import APIRoute
from httpx import ASGITransport, AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from rs_api.api.auth import login as login_mod
from rs_api.api.auth import sessions as sessions_mod
from rs_api.infrastructure.dependencies import get_current_user
from rs_api.main import app
from rs_shared.core.infrastructure.database import get_session
from rs_shared.core.infrastructure.security import get_password_hash, hash_token
from rs_shared.enums import UserRole
from rs_shared.models import RefreshToken, UsedRefreshToken, User
from rs_shared.services.auth.session import refresh_user_tokens
from tests.conftest import (
    TestSessionLocal,
    assert_session_lock_first,
    audit_rows,
    pausing_after_session_lock,
    recorded_sql,
    refresh_blocked_behind_the_lock,
    rotation_in_flight,
    wait_for_lock_waiter,
)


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


@pytest.mark.asyncio
async def test_revoke_others_ignores_expired_cookie_row(test_db):
    async with TestSessionLocal() as session:
        user = await _seed_user(session, "exp@test.com")
        await _add_token(session, user.id, raw="raw-exp", expired=True)  # type: ignore[arg-type]
        await _add_token(session, user.id)  # type: ignore[arg-type]
        _override_user(user)

    async with await _client() as client:
        resp = await client.delete("/auth/sessions/others", headers=_cookie("raw-exp"))
    assert resp.status_code == 409
    assert resp.headers["cache-control"] == "no-store"
    async with TestSessionLocal() as session:
        left = (
            (
                await session.execute(
                    select(RefreshToken).where(RefreshToken.user_id == user.id)
                )
            )
            .scalars()
            .all()
        )
    assert len(left) == 2


def _racing_session(rotate_before_select: bool, out: dict):
    """Session whose first statement (the per-user session lock, #1252) races a
    refresh from another tab: ``refresh_user_tokens`` on a second connection."""

    async def _rotate():
        async with TestSessionLocal() as other:
            _, new_raw, _ = await refresh_user_tokens("raw-race", other)
            await other.commit()
            out["raw"] = new_raw

    async def _dep():
        async with TestSessionLocal() as session:
            real_execute = session.execute
            calls = {"n": 0}

            async def execute(stmt, *a, **kw):
                calls["n"] += 1
                if calls["n"] != 1:
                    return await real_execute(stmt, *a, **kw)
                if rotate_before_select:
                    await _rotate()
                    return await real_execute(stmt, *a, **kw)
                res = await real_execute(stmt, *a, **kw)
                # The rotation now runs concurrently; it must wait for our lock.
                out["task"] = asyncio.create_task(_rotate())
                await asyncio.sleep(0.5)
                return res

            session.execute = execute  # type: ignore[method-assign]
            yield session

    return _dep


@pytest.mark.asyncio
async def test_revoke_others_racing_a_rotation_keeps_the_rotated_row(test_db):
    """A refresh in another tab racing the click must not log this device out."""
    async with TestSessionLocal() as session:
        user = await _seed_user(session, "race@test.com")
        await _add_token(session, user.id, raw="raw-race")  # type: ignore[arg-type]
        await _add_token(session, user.id)  # type: ignore[arg-type]
        _override_user(user)

    out: dict = {}
    app.dependency_overrides[get_session] = _racing_session(False, out)
    async with await _client() as client:
        resp = await client.delete("/auth/sessions/others", headers=_cookie("raw-race"))
    await asyncio.wait_for(out["task"], 5)
    assert resp.status_code == 204
    async with TestSessionLocal() as session:
        left = (
            (
                await session.execute(
                    select(RefreshToken).where(RefreshToken.user_id == user.id)
                )
            )
            .scalars()
            .all()
        )
    assert [t.token_hash for t in left] == [hash_token(out["raw"])]


@pytest.mark.asyncio
async def test_revoke_others_after_a_rotation_won_answers_409(test_db):
    async with TestSessionLocal() as session:
        user = await _seed_user(session, "race2@test.com")
        await _add_token(session, user.id, raw="raw-race")  # type: ignore[arg-type]
        other = await _add_token(session, user.id)  # type: ignore[arg-type]
        _override_user(user)

    out: dict = {}
    app.dependency_overrides[get_session] = _racing_session(True, out)
    async with await _client() as client:
        resp = await client.delete("/auth/sessions/others", headers=_cookie("raw-race"))
    assert resp.status_code == 409
    async with TestSessionLocal() as session:
        assert await session.get(RefreshToken, other.id) is not None


@pytest.mark.asyncio
async def test_errors_are_no_store(test_db):
    async with TestSessionLocal() as session:
        user = await _seed_user(session, "ns@test.com")
        _override_user(user)
    async with await _client() as client:
        r409 = await client.delete("/auth/sessions/others")
        r404 = await client.delete("/auth/sessions/999999")
    assert (r409.status_code, r404.status_code) == (409, 404)
    assert r409.headers["cache-control"] == r404.headers["cache-control"] == "no-store"


@pytest.mark.asyncio
async def test_limits_are_per_route_not_per_path_alias_shares_canonical(test_db):
    async with TestSessionLocal() as session:
        user = await _seed_user(session, "rl@test.com")
        _override_user(user)
    limiter = sessions_mod.limiter
    limiter.enabled = True
    limiter._storage.reset()
    try:
        async with await _client() as client:
            canon = [
                (await client.delete("/auth/sessions")).status_code for _ in range(10)
            ]
            alias = (await client.delete("/api/auth/sessions")).status_code
    finally:
        limiter._storage.reset()
        limiter.enabled = False
    assert canon == [204] * 10
    assert alias == 429


# --- The per-user session lock (#1252): a refresh in flight on another device
# must not outlive a revocation, whichever of the two reaches the DB first.

_REVOKES = ["others", "all", "one"]


async def _revoke(kind: str, target_id: int):
    async with await _client() as client:
        if kind == "others":
            return await client.delete(
                "/auth/sessions/others", headers=_cookie("raw-me")
            )
        if kind == "all":
            return await client.delete("/auth/sessions")
        return await client.delete(f"/auth/sessions/{target_id}")


async def _seed_two_devices(email: str) -> tuple[User, RefreshToken]:
    async with TestSessionLocal() as session:
        user = await _seed_user(session, email)
        await _add_token(session, user.id, raw="raw-me")  # type: ignore[arg-type]
        other = await _add_token(session, user.id, raw="raw-other")  # type: ignore[arg-type]
    _override_user(user)
    return user, other


async def _hashes(user_id: int) -> set[str]:
    async with TestSessionLocal() as session:
        rows = await session.execute(
            select(RefreshToken.token_hash).where(RefreshToken.user_id == user_id)
        )
        return set(rows.scalars())


@pytest.mark.asyncio
@pytest.mark.parametrize("kind", _REVOKES)
async def test_revoke_waits_for_a_rotation_in_flight_and_removes_its_row(test_db, kind):
    """The rotation inserted its new row but hasn't committed when the revoke
    starts. Before #1252 the DELETE skipped that row and the session lived on."""
    user, other = await _seed_two_devices(f"inflight-{kind}@test.com")
    async with rotation_in_flight("raw-other") as new_raw:
        task = asyncio.create_task(_revoke(kind, other.id))  # type: ignore[arg-type]
        await wait_for_lock_waiter()
    resp = await asyncio.wait_for(task, 5)

    if kind == "one":
        # The row that was clicked no longer exists: say so instead of a 204
        # that deleted nothing. The refreshed list shows the rotated session.
        assert resp.status_code == 404
        assert hash_token(new_raw) in await _hashes(user.id)  # type: ignore[arg-type]
    else:
        assert resp.status_code == 204
        assert hash_token(new_raw) not in await _hashes(user.id)  # type: ignore[arg-type]


@pytest.mark.asyncio
@pytest.mark.parametrize("kind", _REVOKES)
async def test_a_rotation_behind_the_revoke_is_refused(test_db, kind):
    """The refresh read its token row before the revoke deleted it, then waited
    on the lock: it must not rotate from that stale read."""
    user, other = await _seed_two_devices(f"behind-{kind}@test.com")
    out: dict = {}

    async def _dep():
        async with pausing_after_session_lock(
            refresh_blocked_behind_the_lock("raw-other", out)
        ) as session:
            yield session

    app.dependency_overrides[get_session] = _dep
    resp = await _revoke(kind, other.id)  # type: ignore[arg-type]
    await asyncio.wait_for(out["task"], 5)

    assert resp.status_code == 204
    assert out["result"] == "refused"
    assert hash_token("raw-other") not in await _hashes(user.id)  # type: ignore[arg-type]
    assert len(await _hashes(user.id)) == (0 if kind == "all" else 1)  # type: ignore[arg-type]


@pytest.mark.asyncio
@pytest.mark.parametrize("kind", _REVOKES)
async def test_revokes_take_the_session_lock_before_any_token_row(test_db, kind):
    _, other = await _seed_two_devices(f"order-{kind}@test.com")
    with recorded_sql() as sql:
        resp = await _revoke(kind, other.id)  # type: ignore[arg-type]
    assert resp.status_code == 204
    assert_session_lock_first(sql, "FOR NO KEY UPDATE")


# --- Guard: the refresh cookie is Path=/auth, so only /auth routes receive it.
# A handler reading it from /api/... silently sees no cookie (sessions did).

_COOKIE = "refresh_token"
# Deprecated aliases kept for one release (sessions_alias.py); never see the cookie.
_ALLOWED_OUTSIDE = "/api/auth/sessions"
_SOURCE_MARKERS = ("request.cookies", "_current_hash(")


def _routes(routes: list[Any], prefix: str = "") -> Iterator[tuple[str, APIRoute]]:
    """Flatten include_router nesting (FastAPI 0.137 keeps _IncludedRouter)."""
    for r in routes:
        if isinstance(r, APIRoute):
            yield prefix + r.path, r
        elif hasattr(r, "original_router"):
            inc = getattr(r.include_context, "prefix", "") or ""
            yield from _routes(r.original_router.routes, prefix + inc)


def _dependants(dep: Dependant) -> Iterator[Dependant]:
    yield dep
    for sub in dep.dependencies:
        yield from _dependants(sub)


def _reads_refresh_cookie(route: APIRoute) -> bool:
    for dep in _dependants(route.dependant):
        if any(p.alias == _COOKIE or p.name == _COOKIE for p in dep.cookie_params):
            return True
        if dep.call is not None:
            try:
                src = inspect.getsource(dep.call)
            except (OSError, TypeError):
                continue
            if any(m in src for m in _SOURCE_MARKERS):
                return True
    return False


def _misplaced_readers(application: FastAPI) -> list[str]:
    return sorted(
        path
        for path, route in _routes(application.routes)
        if not (path == "/auth" or path.startswith("/auth/"))
        and not path.startswith(_ALLOWED_OUTSIDE)
        and _reads_refresh_cookie(route)
    )


def test_login_sets_the_cookie_on_path_auth():
    assert 'path="/auth"' in inspect.getsource(login_mod._set_refresh_cookie)


def test_real_app_reads_the_refresh_cookie_only_under_auth():
    readers = [p for p, r in _routes(app.routes) if _reads_refresh_cookie(r)]
    assert "/auth/refresh" in readers and "/auth/sessions" in readers
    assert _misplaced_readers(app) == []


def _dep_reading_cookie(request: Request) -> str | None:
    return request.cookies.get(_COOKIE)


def test_guard_flags_a_misplaced_reader_of_either_kind():
    scratch = FastAPI()
    r = APIRouter()

    @r.get("/api/x/param")
    async def via_cookie_param(refresh_token: str | None = Cookie(default=None)):
        return refresh_token

    @r.get("/api/x/request")
    async def via_request(request: Request):
        return request.cookies.get(_COOKIE)

    @r.get("/api/x/dependency", dependencies=[Depends(_dep_reading_cookie)])
    async def via_dependency():
        return None

    @r.get("/authx/lookalike")
    async def lookalike(request: Request):
        return request.cookies.get(_COOKIE)

    @r.get("/auth/fine")
    async def fine(request: Request):
        return request.cookies.get(_COOKIE)

    scratch.include_router(r)
    assert _misplaced_readers(scratch) == [
        "/api/x/dependency",
        "/api/x/param",
        "/api/x/request",
        "/authx/lookalike",
    ]
