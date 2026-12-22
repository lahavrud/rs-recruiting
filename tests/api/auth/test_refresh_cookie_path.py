"""Guard: the refresh cookie is ``Path=/auth``, so only routes under ``/auth``
ever receive it. A handler that reads it from ``/api/...`` silently sees no
cookie (sessions did, and ``is_current`` was always false)."""

import inspect
from collections.abc import Iterator
from typing import Any

from fastapi import APIRouter, Cookie, Depends, FastAPI, Request
from fastapi.dependencies.models import Dependant
from fastapi.routing import APIRoute

from rs_api.api.auth import login as login_mod
from rs_api.main import app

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
