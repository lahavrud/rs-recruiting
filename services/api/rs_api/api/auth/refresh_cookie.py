"""The refresh-token cookie: its one name, its one reader, setting and clearing it.

The cookie is ``Path=/auth``: the browser sends it only to routes under
``/auth``, so only those may read it (see ``.claude/rules/auth.md``).
"""

from typing import Annotated, Any

from fastapi import Cookie, Depends, Response

from rs_shared.core.infrastructure.config import settings
from rs_shared.core.infrastructure.security import REFRESH_TTL_LONG

REFRESH_COOKIE = "refresh_token"
# Derived from REFRESH_TTL_LONG so cookie lifetime always matches the DB token TTL.
_REMEMBER_ME_MAX_AGE = int(REFRESH_TTL_LONG.total_seconds())


def read_refresh_cookie(
    refresh_token: Annotated[
        str | None, Cookie(alias=REFRESH_COOKIE, include_in_schema=False)
    ] = None,
) -> str | None:
    """The one reader of the refresh cookie: every handler that needs it takes
    ``RefreshCookie``. The cookie is ``Path=/auth``, so only routes under
    ``/auth`` ever receive it; ``test_refresh_cookie.py`` checks that by
    this function's identity. Hidden from the OpenAPI schema like the
    ``request.cookies`` reads it replaced."""
    return refresh_token or None


RefreshCookie = Annotated[str | None, Depends(read_refresh_cookie)]


def _is_refresh_cookie_secure() -> bool:
    """Default the refresh cookie's ``Secure`` flag to True everywhere
    except the test suite and the staging environment.

    Was ``environment == "production"`` — which left development shipping the
    cookie over plain HTTP. httpx in our tests hits the API at ``http://test/``,
    which isn't localhost from the cookie-store's perspective, so secure cookies
    are silently dropped — ``settings.testing`` is the documented opt-out for
    that one consumer.

    Staging is the other opt-out: it has no TLS (direct HTTP on port 80, no
    CloudFront in front), so a ``Secure`` cookie would be dropped by the browser
    and break the refresh-token flow. Acceptable for a throwaway RC environment.
    """
    return not settings.testing and settings.environment != "staging"


def set_refresh_cookie(
    response: Response, token: str, *, remember_me: bool = False
) -> None:
    kwargs: dict[str, Any] = dict(
        key=REFRESH_COOKIE,
        value=token,
        httponly=True,
        secure=_is_refresh_cookie_secure(),
        samesite="strict",
        path="/auth",
    )
    if remember_me:
        kwargs["max_age"] = _REMEMBER_ME_MAX_AGE
    response.set_cookie(**kwargs)


def clear_refresh_cookie(response: Response) -> None:
    response.delete_cookie(
        key=REFRESH_COOKIE,
        path="/auth",
        httponly=True,
        secure=_is_refresh_cookie_secure(),
        samesite="strict",
    )
