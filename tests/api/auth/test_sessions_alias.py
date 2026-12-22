"""Deprecated /api/auth/sessions* paths (remove with sessions_alias.py)."""

import pytest
from httpx import ASGITransport, AsyncClient

from rs_api.infrastructure.dependencies import get_current_user
from rs_api.main import app
from rs_shared.core.infrastructure.database import get_session
from rs_shared.core.infrastructure.security import get_password_hash
from rs_shared.enums import UserRole
from rs_shared.models import User
from tests.conftest import TestSessionLocal


async def _override_session():
    async with TestSessionLocal() as session:
        yield session


@pytest.fixture(autouse=True)
def _overrides():
    app.dependency_overrides[get_session] = _override_session
    yield
    app.dependency_overrides.pop(get_session, None)
    app.dependency_overrides.pop(get_current_user, None)


@pytest.mark.asyncio
async def test_legacy_paths_still_served_no_store_and_hidden_from_schema(test_db):
    async with TestSessionLocal() as session:
        user = User(
            email="alias@test.com",
            hashed_password=get_password_hash("Secret1!"),  # pragma: allowlist secret
            role=UserRole.CANDIDATE,
            is_active=True,
        )
        session.add(user)
        await session.commit()
        await session.refresh(user)

    async def _resolver() -> User:
        return user

    app.dependency_overrides[get_current_user] = _resolver
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://test"
    ) as client:
        listed = await client.get("/api/auth/sessions")
        missing = await client.delete("/api/auth/sessions/999999")
        others = await client.delete("/api/auth/sessions/others")
    assert listed.status_code == 200
    assert listed.headers["cache-control"] == "no-store"
    assert missing.status_code == 404
    assert others.status_code == 422  # not aliased: it is read as a session id
    assert not [p for p in app.openapi()["paths"] if p.startswith("/api/auth/sessions")]
