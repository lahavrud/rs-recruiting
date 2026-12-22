"""Deprecated ``/api/auth/sessions*`` paths, served by the ``/auth/sessions`` handlers.

Only here so SPA bundles loaded before the move keep working for one release.
The refresh cookie is ``Path=/auth`` and never reaches these paths, so
``is_current`` is false and ``/others`` is deliberately not aliased (it could
only ever answer 409). Delete this module, its include in ``main.py`` and
``tests/api/auth/test_sessions_alias.py`` in the next release.
"""

from fastapi import APIRouter, Depends

from rs_api.api.auth.sessions import (
    list_sessions,
    no_store,
    revoke_all_sessions,
    revoke_session,
)
from rs_shared.schemas.auth import SessionRead

_PATH = "/api/auth/sessions"

router = APIRouter(
    tags=["auth"], include_in_schema=False, dependencies=[Depends(no_store)]
)
router.add_api_route(
    _PATH, list_sessions, methods=["GET"], response_model=list[SessionRead]
)
router.add_api_route(_PATH, revoke_all_sessions, methods=["DELETE"], status_code=204)
router.add_api_route(
    _PATH + "/{session_id}", revoke_session, methods=["DELETE"], status_code=204
)
