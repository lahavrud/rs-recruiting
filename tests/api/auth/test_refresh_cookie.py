"""The refresh cookie: one reader, and only routes under /auth use it."""

import ast
import inspect
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest
from fastapi import APIRouter, Cookie, Depends, FastAPI
from fastapi.dependencies.models import Dependant
from fastapi.routing import APIRoute

from rs_api.api.auth import refresh_cookie as cookie_mod
from rs_api.main import app

# --- Guard: the refresh cookie is Path=/auth, so only /auth routes receive it.
# A handler reading it from /api/... silently sees no cookie (sessions did).
# There is one reader, ``refresh_cookie.read_refresh_cookie``. (a) finds every
# route that uses it, by identity, and (b) checks that nothing else in the
# backend reads a cookie at all, so a reader (a) can't see can't exist.
# Deliberate obfuscation (``getattr(r, "coo" + "kies")``, parsing
# ``scope["headers"]``) is out of scope.

# Deprecated aliases kept for one release (sessions_alias.py); never see the cookie.
_ALIAS_PATHS = frozenset({"/api/auth/sessions", "/api/auth/sessions/{session_id}"})
_REPO = Path(__file__).resolve().parents[3]
_READER_MODULE = "services/api/rs_api/api/auth/refresh_cookie.py"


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
    """Exact: the one reader in the dependency tree, or a stray ``Cookie()``
    parameter with the cookie's name anywhere in it."""
    return any(
        dep.call is cookie_mod.read_refresh_cookie
        or any(p.alias == cookie_mod.REFRESH_COOKIE for p in dep.cookie_params)
        for dep in _dependants(route.dependant)
    )


def _misplaced_readers(application: FastAPI) -> list[str]:
    return sorted(
        path
        for path, route in _routes(application.routes)
        if not (path == "/auth" or path.startswith("/auth/"))
        and path not in _ALIAS_PATHS
        and _reads_refresh_cookie(route)
    )


def _cookie_access(source: str) -> list[str]:
    """Every way ``source`` could read a cookie: ``.cookies``, the cookie's
    name as a literal, a ``Cookie()`` parameter, or the raw Cookie header."""
    found = []
    for node in ast.walk(ast.parse(source)):
        if isinstance(node, ast.Attribute) and node.attr == "cookies":
            found.append(".cookies")
        elif isinstance(node, ast.Constant) and isinstance(node.value, str):
            if node.value == cookie_mod.REFRESH_COOKIE:
                found.append(repr(node.value))
            elif node.value.lower() == "cookie":
                found.append("Cookie header")
        elif isinstance(node, ast.Call):
            func = node.func
            name = func.id if isinstance(func, ast.Name) else getattr(func, "attr", "")
            if name == "Cookie":
                found.append("Cookie()")
    return found


def test_login_sets_the_cookie_on_path_auth():
    assert 'path="/auth"' in inspect.getsource(cookie_mod.set_refresh_cookie)


def test_real_app_reads_the_refresh_cookie_only_under_auth():
    readers = {p for p, r in _routes(app.routes) if _reads_refresh_cookie(r)}
    assert {
        "/auth/refresh",
        "/auth/logout",
        "/auth/me/password",
        "/auth/sessions",
        "/auth/sessions/others",
        "/auth/sessions/{session_id}",
    } <= readers
    assert _misplaced_readers(app) == []


def test_only_the_reader_touches_cookies_in_the_backend():
    hits: dict[str, list[str]] = {}
    for root in ("services", "libs"):
        for path in sorted((_REPO / root).rglob("*.py")):
            if found := _cookie_access(path.read_text(encoding="utf-8")):
                hits[path.relative_to(_REPO).as_posix()] = found
    assert sorted(hits.pop(_READER_MODULE)) == ["'refresh_token'", "Cookie()"]
    assert hits == {}


def _nested_dep(raw: cookie_mod.RefreshCookie) -> str | None:
    return raw


def test_guard_flags_a_misplaced_reader_of_any_kind():
    scratch = FastAPI()
    r = APIRouter()

    @r.get("/api/x/param")
    async def via_cookie_param(refresh_token: str | None = Cookie(default=None)):
        return refresh_token

    @r.get("/api/x/reader")
    async def via_reader(raw: cookie_mod.RefreshCookie):
        return raw

    @r.get("/api/x/nested", dependencies=[Depends(_nested_dep)])
    async def via_nested_dependency():
        return None

    @r.get("/api/auth/sessionsX/peek")
    async def alias_prefix_lookalike(raw: cookie_mod.RefreshCookie):
        return raw

    @r.get("/authx/lookalike")
    async def lookalike(raw: cookie_mod.RefreshCookie):
        return raw

    @r.get("/auth/fine")
    async def fine(raw: cookie_mod.RefreshCookie):
        return raw

    @r.get("/api/auth/sessions")
    async def deprecated_alias(raw: cookie_mod.RefreshCookie):
        return raw

    scratch.include_router(r)
    assert _misplaced_readers(scratch) == [
        "/api/auth/sessionsX/peek",
        "/api/x/nested",
        "/api/x/param",
        "/api/x/reader",
        "/authx/lookalike",
    ]


@pytest.mark.parametrize(
    ("source", "expected"),
    [
        ("def f(req):\n    return req.cookies.get('x')\n", [".cookies"]),
        ("def f(request):\n    jar = request.cookies\n    return jar\n", [".cookies"]),
        ("NAME = 'refresh_token'\n", ["'refresh_token'"]),
        ("def f(r):\n    return r.headers.get('Cookie')\n", ["Cookie header"]),
        ("def f(t=Cookie(default=None)):\n    return t\n", ["Cookie()"]),
        ("def f(t=params.Cookie()):\n    return t\n", ["Cookie()"]),
        ("def f(r):\n    return r.headers.get('refresh_token_missing')\n", []),
    ],
)
def test_source_check_flags_every_other_way_to_read_a_cookie(source, expected):
    assert _cookie_access(source) == expected
