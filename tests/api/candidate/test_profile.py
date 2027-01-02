"""API tests for /api/candidate/me + resume endpoints (Sprint 11 / #608)."""

from unittest.mock import AsyncMock, patch

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from rs_api.infrastructure.dependencies import get_current_candidate, get_current_user
from rs_api.main import app
from rs_shared.core.infrastructure.database import get_session
from rs_shared.core.infrastructure.security import get_password_hash
from rs_shared.enums import UserRole
from rs_shared.models import CandidateProfile, User
from tests.conftest import TestSessionLocal, audit_rows


async def _override_session():
    async with TestSessionLocal() as session:
        yield session


# Re-applied per-test because shared fixtures elsewhere in the suite call
# ``app.dependency_overrides.clear()`` on teardown, which would wipe a
# module-level assignment and route subsequent requests through the
# production engine.
@pytest.fixture(autouse=True)
def _install_session_override():
    app.dependency_overrides[get_session] = _override_session
    yield
    app.dependency_overrides.pop(get_session, None)


async def _seed_candidate(
    session: AsyncSession, email: str = "me@test.com"
) -> tuple[User, CandidateProfile]:
    user = User(
        email=email,
        hashed_password=get_password_hash("Secret1!"),  # pragma: allowlist secret
        role=UserRole.CANDIDATE,
        is_active=True,
    )
    session.add(user)
    await session.flush()
    profile = CandidateProfile(
        user_id=user.id,
        full_name="Me Test",
        email=email,
        phone="050-000-0001",
        linkedin_url="https://linkedin.com/in/me",
    )
    session.add(profile)
    await session.commit()
    await session.refresh(user)
    await session.refresh(profile)
    return user, profile


def _override_user(user_id: int, email: str):
    """Override only ``get_current_user`` so the chain's profile lookup
    runs against the request's session (avoids cross-session attach errors)."""

    async def _resolver() -> User:
        from rs_shared.enums import UserRole as _UR

        # Minimal stub — enough for get_current_candidate to verify role and
        # filter the profile lookup by user_id.
        return User(
            id=user_id,
            email=email,
            hashed_password="x",  # pragma: allowlist secret
            role=_UR.CANDIDATE,
            is_active=True,
        )

    app.dependency_overrides[get_current_user] = _resolver


@pytest.fixture(autouse=True)
def _isolate_dep_overrides():
    yield
    app.dependency_overrides.pop(get_current_user, None)
    app.dependency_overrides.pop(get_current_candidate, None)


async def _client() -> AsyncClient:
    return AsyncClient(transport=ASGITransport(app=app), base_url="http://test")


@pytest.mark.asyncio
async def test_get_me_returns_profile_with_user_email(test_db):
    async with TestSessionLocal() as session:
        user, profile = await _seed_candidate(session, "get-me@test.com")
        _override_user(user.id, user.email)

    async with await _client() as client:
        resp = await client.get("/api/candidate/me")
    assert resp.status_code == 200
    body = resp.json()
    assert body["email"] == "get-me@test.com"
    assert body["full_name"] == "Me Test"
    assert body["linkedin_url"] == "https://linkedin.com/in/me"


@pytest.mark.asyncio
async def test_patch_me_updates_allowed_fields(test_db):
    async with TestSessionLocal() as session:
        user, profile = await _seed_candidate(session, "patch@test.com")
        _override_user(user.id, user.email)

    async with await _client() as client:
        resp = await client.patch(
            "/api/candidate/me",
            json={"full_name": "New Name", "phone": "052-111-2233"},
        )
    assert resp.status_code == 200
    body = resp.json()
    assert body["full_name"] == "New Name"
    assert body["phone"] == "052-111-2233"

    # The candidate is the actor; only the field names are recorded.
    [row] = await audit_rows("candidate.profile_update")
    assert (row.target_id, row.actor_user_id, row.ip_address) == (
        profile.id,
        user.id,
        "127.0.0.1",
    )
    assert row.detail == "fields=full_name,phone"


@pytest.mark.asyncio
async def test_patch_me_rejects_email_change_with_400(test_db):
    async with TestSessionLocal() as session:
        user, profile = await _seed_candidate(session, "email-locked@test.com")
        _override_user(user.id, user.email)

    async with await _client() as client:
        resp = await client.patch(
            "/api/candidate/me",
            json={"email": "spoof@test.com", "full_name": "Hacker"},
        )
    assert resp.status_code == 400
    assert resp.json()["detail"] == "email_not_editable"


@pytest.mark.asyncio
async def test_patch_me_rejects_invalid_phone(test_db):
    async with TestSessionLocal() as session:
        user, profile = await _seed_candidate(session, "bad-phone@test.com")
        _override_user(user.id, user.email)

    async with await _client() as client:
        resp = await client.patch(
            "/api/candidate/me",
            json={"phone": "not-a-phone"},
        )
    assert resp.status_code == 422


@pytest.mark.asyncio
async def test_resume_upload_then_delete_roundtrip(test_db):
    async with TestSessionLocal() as session:
        user, profile = await _seed_candidate(session, "resume@test.com")
        _override_user(user.id, user.email)

    mock_storage = AsyncMock()
    mock_storage.upload_file = AsyncMock(return_value="resumes/new-key.pdf")
    mock_storage.delete_file = AsyncMock(return_value=True)

    pdf_bytes = b"%PDF-1.4" + b"\x00" * 100

    with patch(
        "rs_api.api.candidate.profile.get_storage_provider", return_value=mock_storage
    ):
        async with await _client() as client:
            up = await client.post(
                "/api/candidate/me/resume",
                files={"resume": ("cv.pdf", pdf_bytes, "application/pdf")},
            )
            assert up.status_code == 200
            assert up.json()["resume_path"] == "resumes/new-key.pdf"

            rm = await client.delete("/api/candidate/me/resume")
            assert rm.status_code == 200
            assert rm.json()["resume_path"] is None
            mock_storage.delete_file.assert_awaited()


@pytest.fixture
def cv_limiter_on():
    from rs_api.infrastructure.limiter import limiter

    limiter.enabled = True
    limiter._storage.reset()
    try:
        yield
    finally:
        limiter._storage.reset()
        limiter.enabled = False


@pytest.mark.asyncio
async def test_resume_upload_is_rate_limited_per_account(test_db, cv_limiter_on):
    """10 CV uploads an hour per account, counted before the file is read."""
    from rs_api.infrastructure.limiter import enforce_cv_upload_limit

    async with TestSessionLocal() as session:
        user, _ = await _seed_candidate(session, "rate@test.com")
        _override_user(user.id, user.email)
    for _ in range(10):
        enforce_cv_upload_limit(user.id)  # pyright: ignore[reportArgumentType]

    mock_storage = AsyncMock()
    with patch(
        "rs_api.api.candidate.profile.get_storage_provider", return_value=mock_storage
    ):
        async with await _client() as client:
            resp = await client.post(
                "/api/candidate/me/resume",
                files={"resume": ("cv.pdf", b"%PDF-1.4", "application/pdf")},
            )
    assert resp.status_code == 429
    assert resp.json()["detail"] == "too_many_requests"
    mock_storage.upload_file.assert_not_called()


@pytest.mark.asyncio
async def test_resume_upload_rejects_wrong_extension(test_db):
    async with TestSessionLocal() as session:
        user, profile = await _seed_candidate(session, "bad-ext@test.com")
        _override_user(user.id, user.email)

    mock_storage = AsyncMock()
    with patch(
        "rs_api.api.candidate.profile.get_storage_provider", return_value=mock_storage
    ):
        async with await _client() as client:
            resp = await client.post(
                "/api/candidate/me/resume",
                files={"resume": ("doc.txt", b"plain text", "text/plain")},
            )
    assert resp.status_code == 422
    assert resp.json()["detail"] == "unsupported_file_type"
    mock_storage.upload_file.assert_not_called()


@pytest.mark.asyncio
async def test_resume_upload_refuses_a_doc_declared_as_pdf(test_db):
    """A macro-capable OLE ``.doc`` sent as ``application/pdf`` was stored:
    the type gate read the client's header. Now the extension decides."""
    async with TestSessionLocal() as session:
        user, profile = await _seed_candidate(session, "doc-as-pdf@test.com")
        _override_user(user.id, user.email)

    mock_storage = AsyncMock()
    ole = b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1" + b"\x00" * 100
    with patch(
        "rs_api.api.candidate.profile.get_storage_provider", return_value=mock_storage
    ):
        async with await _client() as client:
            resp = await client.post(
                "/api/candidate/me/resume",
                files={"resume": ("cv.doc", ole, "application/pdf")},
            )
    assert resp.status_code == 422
    assert resp.json()["detail"] == "unsupported_file_type"
    mock_storage.upload_file.assert_not_called()


@pytest.mark.asyncio
async def test_resume_upload_rejects_oversized_file(test_db):
    """Profile resume upload rejects files over 10 MB with 413."""
    async with TestSessionLocal() as session:
        user, profile = await _seed_candidate(session, "big-file@test.com")
        _override_user(user.id, user.email)

    mock_storage = AsyncMock()
    large_content = b"%PDF-1.4" + b"x" * (11 * 1024 * 1024)
    with patch(
        "rs_api.api.candidate.profile.get_storage_provider", return_value=mock_storage
    ):
        async with await _client() as client:
            resp = await client.post(
                "/api/candidate/me/resume",
                files={"resume": ("big.pdf", large_content, "application/pdf")},
            )
    assert resp.status_code == 413
    assert resp.json()["detail"] == "file_too_large"
    mock_storage.upload_file.assert_not_called()


# ---------------------------------------------------------------------------
# PATCH /api/candidate/me/email-preferences (#1287)
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_email_preferences_turn_status_emails_off_and_back_on(test_db):
    async with TestSessionLocal() as session:
        user, profile = await _seed_candidate(session, "prefs@test.com")
        _override_user(user.id, user.email)
    url = "/api/candidate/me/email-preferences"

    async with await _client() as client:
        assert (await client.get("/api/candidate/me")).json()[
            "status_emails_off_at"
        ] is None
        off = await client.patch(url, json={"status_emails": False})
        on = await client.patch(url, json={"status_emails": True})

    assert off.status_code == 200
    assert off.json()["status_emails_off_at"] is not None
    assert on.status_code == 200
    assert on.json()["status_emails_off_at"] is None
    assert [r.detail for r in await audit_rows("candidate.status_emails_off")] == [
        "via profile"
    ]
    assert len(await audit_rows("candidate.status_emails_on")) == 1


@pytest.mark.asyncio
async def test_email_preferences_take_only_the_status_emails_switch(test_db):
    async with TestSessionLocal() as session:
        user, _ = await _seed_candidate(session, "prefs-extra@test.com")
        _override_user(user.id, user.email)

    async with await _client() as client:
        extra = await client.patch(
            "/api/candidate/me/email-preferences",
            json={"status_emails": False, "security_emails": False},
        )
        empty = await client.patch("/api/candidate/me/email-preferences", json={})

    assert extra.status_code == empty.status_code == 422
