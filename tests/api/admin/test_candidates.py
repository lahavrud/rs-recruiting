"""Integration tests for admin candidate management endpoints."""

from datetime import datetime, timedelta, timezone
from unittest.mock import AsyncMock, patch

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from rs_shared.enums import UserRole
from rs_shared.models import AuditLog, CandidateProfile, User


@pytest.mark.asyncio
async def test_list_candidates_empty(admin_client: AsyncClient):
    """Returns an empty page when no candidates exist."""
    response = await admin_client.get("/api/admin/candidates")
    assert response.status_code == 200
    assert response.json() == {"items": [], "next_cursor": None}


@pytest.mark.asyncio
async def test_list_candidates_success(
    admin_client: AsyncClient,
    candidate_profile: CandidateProfile,
):
    """Returns the candidate inside a CursorPage envelope."""
    response = await admin_client.get("/api/admin/candidates")
    assert response.status_code == 200

    data = response.json()
    assert data["next_cursor"] is None
    assert len(data["items"]) == 1
    assert data["items"][0]["id"] == candidate_profile.id
    assert data["items"][0]["full_name"] == candidate_profile.full_name
    assert data["items"][0]["email"] == candidate_profile.email


@pytest.mark.asyncio
async def test_list_candidates_requires_admin(public_client: AsyncClient):
    """Unauthenticated clients cannot access the candidates list."""
    response = await public_client.get("/api/admin/candidates")
    assert response.status_code == 401


@pytest.mark.asyncio
async def test_list_candidates_filters_by_q(
    admin_client: AsyncClient,
    candidate_profile: CandidateProfile,
):
    """`q` filters by name/email/phone, case-insensitively."""
    response = await admin_client.get(
        "/api/admin/candidates",
        params={"q": candidate_profile.full_name.upper()[:4]},
    )
    assert response.status_code == 200
    data = response.json()
    assert len(data["items"]) == 1
    assert data["items"][0]["id"] == candidate_profile.id

    no_match = await admin_client.get(
        "/api/admin/candidates", params={"q": "zzz-no-such-candidate"}
    )
    assert no_match.status_code == 200
    assert no_match.json()["items"] == []


@pytest.mark.asyncio
async def test_list_candidates_invalid_cursor_returns_400(admin_client: AsyncClient):
    """Garbage cursors return 400 instead of leaking a stack trace."""
    response = await admin_client.get(
        "/api/admin/candidates", params={"cursor": "not-a-real-cursor"}
    )
    assert response.status_code == 400


@pytest.mark.asyncio
async def test_list_candidates_sort_by_name(
    admin_client: AsyncClient, session: AsyncSession
):
    """`sort=name&order=asc` orders the response alphabetically."""
    session.add_all(
        [
            CandidateProfile(
                full_name="Bob", email="bob@test.com", phone="050-2222222"
            ),
            CandidateProfile(
                full_name="Alice", email="alice@test.com", phone="050-1111111"
            ),
        ]
    )
    await session.commit()

    response = await admin_client.get(
        "/api/admin/candidates", params={"sort": "name", "order": "asc"}
    )
    assert response.status_code == 200
    names = [item["full_name"] for item in response.json()["items"]]
    assert names == ["Alice", "Bob"]


@pytest.mark.asyncio
# "score" was the AI ranking, removed with the embeddings.
@pytest.mark.parametrize("sort", ["email", "score"])
async def test_list_candidates_invalid_sort_returns_422(
    admin_client: AsyncClient, sort: str
):
    response = await admin_client.get("/api/admin/candidates", params={"sort": sort})
    assert response.status_code == 422


@pytest.mark.asyncio
async def test_list_candidates_cursor_rejects_sort_change_returns_400(
    admin_client: AsyncClient, session: AsyncSession
):
    """Changing `sort` with a stale cursor is rejected, not silently misordered."""
    session.add_all(
        [
            CandidateProfile(
                full_name=f"User{i:02d}",
                email=f"user{i:02d}@test.com",
                phone="050-0000000",
            )
            for i in range(15)
        ]
    )
    await session.commit()

    first = await admin_client.get(
        "/api/admin/candidates", params={"limit": 10, "sort": "created_at"}
    )
    cursor = first.json()["next_cursor"]
    assert cursor is not None

    response = await admin_client.get(
        "/api/admin/candidates",
        params={"cursor": cursor, "sort": "name"},
    )
    assert response.status_code == 400


@pytest.mark.asyncio
async def test_list_candidates_paginates_through_all(
    admin_client: AsyncClient, session: AsyncSession
):
    """Page-by-page traversal covers every candidate exactly once."""
    base = datetime(2026, 1, 1, tzinfo=timezone.utc)
    for i in range(25):
        session.add(
            CandidateProfile(
                full_name=f"User {i:02d}",
                email=f"user{i:02d}@test.com",
                phone="050-0000000",
                created_at=base + timedelta(minutes=i),
            )
        )
    await session.commit()

    seen: list[str] = []
    cursor: str | None = None
    while True:
        params: dict[str, str | int] = {"limit": 10}
        if cursor is not None:
            params["cursor"] = cursor
        response = await admin_client.get("/api/admin/candidates", params=params)
        assert response.status_code == 200
        data = response.json()
        seen.extend(item["email"] for item in data["items"])
        if data["next_cursor"] is None:
            break
        cursor = data["next_cursor"]

    assert len(seen) == 25
    assert seen[0] == "user24@test.com"
    assert seen[-1] == "user00@test.com"


# ── GET /api/admin/candidates/{id} ────────────────────────────────────────────


@pytest.mark.asyncio
async def test_get_candidate_returns_profile(
    admin_client: AsyncClient, candidate_profile: CandidateProfile
):
    response = await admin_client.get(f"/api/admin/candidates/{candidate_profile.id}")
    assert response.status_code == 200
    data = response.json()
    assert data["id"] == candidate_profile.id
    assert data["email"] == candidate_profile.email
    # Nothing happened since the sign-up, so that dates them.
    assert datetime.fromisoformat(data["last_activity"]) == candidate_profile.created_at


@pytest.mark.asyncio
async def test_get_candidate_not_found(admin_client: AsyncClient):
    response = await admin_client.get("/api/admin/candidates/99999")
    assert response.status_code == 404


@pytest.mark.asyncio
async def test_get_candidate_requires_admin(
    public_client: AsyncClient, candidate_profile: CandidateProfile
):
    response = await public_client.get(f"/api/admin/candidates/{candidate_profile.id}")
    assert response.status_code == 401


# ── GET /api/admin/candidates/{id}/activity ───────────────────────────────────


@pytest.mark.asyncio
async def test_get_candidate_activity_empty(
    admin_client: AsyncClient, candidate_profile: CandidateProfile
):
    response = await admin_client.get(
        f"/api/admin/candidates/{candidate_profile.id}/activity"
    )
    assert response.status_code == 200
    assert response.json() == {"items": [], "next_cursor": None}


@pytest.mark.asyncio
async def test_get_candidate_activity_merges_application_events(
    admin_client: AsyncClient,
    candidate_profile: CandidateProfile,
    application,
    session: AsyncSession,
):
    session.add(
        AuditLog(
            action="candidate.consent",
            target_type="CandidateProfile",
            target_id=candidate_profile.id,
        )
    )
    session.add(
        AuditLog(
            action="application.status_change",
            target_type="Application",
            target_id=application.id,
            detail="PENDING_ADMIN_REVIEW->APPROVED_BY_ADMIN",
        )
    )
    await session.commit()

    response = await admin_client.get(
        f"/api/admin/candidates/{candidate_profile.id}/activity"
    )
    assert response.status_code == 200
    items = response.json()["items"]
    actions = {item["action"] for item in items}
    assert actions == {"candidate.consent", "application.status_change"}
    status_change = next(i for i in items if i["action"] == "application.status_change")
    assert status_change["job_title"] == "Senior Python Developer"
    consent = next(i for i in items if i["action"] == "candidate.consent")
    assert consent["job_title"] is None


@pytest.mark.asyncio
async def test_get_candidate_activity_not_found(admin_client: AsyncClient):
    response = await admin_client.get("/api/admin/candidates/99999/activity")
    assert response.status_code == 404


@pytest.mark.asyncio
async def test_get_candidate_activity_requires_admin(
    public_client: AsyncClient, candidate_profile: CandidateProfile
):
    response = await public_client.get(
        f"/api/admin/candidates/{candidate_profile.id}/activity"
    )
    assert response.status_code == 401


# ── DELETE /api/admin/candidates/{id} ─────────────────────────────────────────


@pytest.mark.asyncio
async def test_delete_candidate_succeeds(
    admin_client: AsyncClient, candidate_profile: CandidateProfile
):
    response = await admin_client.delete(
        f"/api/admin/candidates/{candidate_profile.id}"
    )
    assert response.status_code == 204

    # Profile is tombstoned — still exists, not 404.
    follow_up = await admin_client.get(f"/api/admin/candidates/{candidate_profile.id}")
    assert follow_up.status_code == 200
    assert follow_up.json()["is_deleted"] is True


@pytest.mark.asyncio
async def test_delete_candidate_removes_resume_from_storage(
    admin_client: AsyncClient, session: AsyncSession
):
    """Tombstoning a candidate via the API triggers storage cleanup for their resume."""
    candidate = CandidateProfile(
        full_name="Resume Owner",
        email="resowner@test.com",
        phone="050-1234567",
        resume_path="resumes/abc-uuid.pdf",
    )
    session.add(candidate)
    await session.commit()
    await session.refresh(candidate)

    with patch("rs_api.api.admin.candidates.get_storage_provider") as storage_factory:
        delete_mock = AsyncMock(return_value=True)
        storage_factory.return_value.delete_file = delete_mock

        response = await admin_client.delete(f"/api/admin/candidates/{candidate.id}")

    assert response.status_code == 204
    delete_mock.assert_awaited_once_with("resumes/abc-uuid.pdf")


@pytest.mark.asyncio
async def test_delete_candidate_already_deleted_returns_409(
    admin_client: AsyncClient, session: AsyncSession
):
    """Second DELETE on an already-tombstoned candidate returns 409."""
    from datetime import datetime, timezone

    candidate = CandidateProfile(
        full_name="[מחוק]",
        email="already-gone@deleted",
        deleted_at=datetime.now(timezone.utc),
    )
    session.add(candidate)
    await session.commit()
    await session.refresh(candidate)

    response = await admin_client.delete(f"/api/admin/candidates/{candidate.id}")
    assert response.status_code == 409
    assert response.json()["detail"] == "candidate_already_deleted"


@pytest.mark.asyncio
async def test_list_candidates_response_includes_admin_fields(
    admin_client: AsyncClient, candidate_profile: CandidateProfile
):
    """Response items include the derived admin fields."""
    response = await admin_client.get("/api/admin/candidates")
    assert response.status_code == 200
    item = response.json()["items"][0]
    assert "has_account" in item
    assert "is_deleted" in item
    assert "user_email" in item
    assert "user_is_active" in item


@pytest.mark.asyncio
async def test_list_candidates_excludes_deleted_by_default(
    admin_client: AsyncClient, session: AsyncSession
):
    """Tombstoned profiles are hidden unless ``include_deleted=true``."""
    from datetime import datetime, timezone

    tombstone = CandidateProfile(
        full_name="[מחוק]",
        email="tombstone@deleted",
        deleted_at=datetime.now(timezone.utc),
    )
    session.add(tombstone)
    await session.commit()

    response = await admin_client.get("/api/admin/candidates")
    assert response.status_code == 200
    emails = [item["email"] for item in response.json()["items"]]
    assert "tombstone@deleted" not in emails


@pytest.mark.asyncio
async def test_list_candidates_include_deleted(
    admin_client: AsyncClient, session: AsyncSession
):
    """``include_deleted=true`` surfaces tombstoned profiles."""
    from datetime import datetime, timezone

    tombstone = CandidateProfile(
        full_name="[מחוק]",
        email="shown-deleted@deleted",
        deleted_at=datetime.now(timezone.utc),
    )
    session.add(tombstone)
    await session.commit()

    response = await admin_client.get(
        "/api/admin/candidates", params={"include_deleted": "true"}
    )
    assert response.status_code == 200
    emails = [item["email"] for item in response.json()["items"]]
    assert "shown-deleted@deleted" in emails


@pytest.mark.asyncio
async def test_list_candidates_has_account_filter(
    admin_client: AsyncClient, session: AsyncSession
):
    """``has_account=false`` returns only anonymous leads."""
    from rs_shared.core.infrastructure.security import get_password_hash

    user = User(
        email="linked@test.com",
        hashed_password=get_password_hash("Secret1!"),  # pragma: allowlist secret
        role=UserRole.CANDIDATE,
        is_active=True,
    )
    session.add(user)
    await session.flush()
    linked = CandidateProfile(
        user_id=user.id, full_name="Linked", email="linked@test.com"
    )
    anon = CandidateProfile(full_name="Anon", email="anon@test.com")
    session.add_all([linked, anon])
    await session.commit()

    anon_resp = await admin_client.get(
        "/api/admin/candidates", params={"has_account": "false"}
    )
    assert anon_resp.status_code == 200
    anon_emails = [item["email"] for item in anon_resp.json()["items"]]
    assert "anon@test.com" in anon_emails
    assert "linked@test.com" not in anon_emails

    linked_resp = await admin_client.get(
        "/api/admin/candidates", params={"has_account": "true"}
    )
    assert linked_resp.status_code == 200
    linked_emails = [item["email"] for item in linked_resp.json()["items"]]
    assert "linked@test.com" in linked_emails
    assert "anon@test.com" not in linked_emails


@pytest.mark.asyncio
async def test_delete_candidate_not_found(admin_client: AsyncClient):
    response = await admin_client.delete("/api/admin/candidates/99999")
    assert response.status_code == 404


@pytest.mark.asyncio
async def test_candidate_endpoints_require_admin(
    public_client: AsyncClient, candidate_profile: CandidateProfile
):
    delete_resp = await public_client.delete(
        f"/api/admin/candidates/{candidate_profile.id}"
    )
    assert delete_resp.status_code == 401


@pytest.mark.asyncio
async def test_search_candidates_by_phone(
    admin_client: AsyncClient, session: AsyncSession
):
    """`/candidates/search` finds a person by a number typed another way."""
    session.add(
        CandidateProfile(
            full_name="נועה כהן", email="noa@test.com", phone="050-123-4567"
        )
    )
    await session.commit()

    response = await admin_client.get(
        "/api/admin/candidates/search", params={"q": "+972 50 123 4567"}
    )

    assert response.status_code == 200
    assert [(h["full_name"], h["applications"]) for h in response.json()] == [
        ("נועה כהן", [])
    ]


@pytest.mark.asyncio
async def test_search_candidates_needs_two_characters(admin_client: AsyncClient):
    response = await admin_client.get("/api/admin/candidates/search", params={"q": "נ"})
    assert response.status_code == 422


@pytest.mark.asyncio
async def test_search_candidates_requires_admin(public_client: AsyncClient):
    response = await public_client.get(
        "/api/admin/candidates/search", params={"q": "נועה"}
    )
    assert response.status_code == 401


@pytest.mark.asyncio
async def test_search_candidates_forbids_a_company(company_role_client: AsyncClient):
    response = await company_role_client.get(
        "/api/admin/candidates/search", params={"q": "נועה"}
    )
    assert response.status_code == 403


@pytest.mark.asyncio
async def test_search_candidates_forbids_a_candidate(
    candidate_role_client: AsyncClient,
):
    response = await candidate_role_client.get(
        "/api/admin/candidates/search", params={"q": "נועה"}
    )
    assert response.status_code == 403


@pytest.mark.asyncio
async def test_candidate_list_returns_rows_and_a_match(
    admin_client: AsyncClient, session: AsyncSession
):
    person = CandidateProfile(
        full_name="דנה", email="dana@test.com", parsed_text="ניסיון באחזקת מבנים"
    )
    session.add(person)
    await session.commit()

    response = await admin_client.get(
        "/api/admin/candidates/list", params={"q": "אחזקת"}
    )

    assert response.status_code == 200
    (row,) = response.json()["items"]
    assert row["id"] == person.id
    assert row["match"]["field"] == "cv"
    assert "אחזקת" in row["match"]["snippet"]
    assert row["applications"] == [] and row["has_cv"] is False


@pytest.mark.asyncio
async def test_candidate_list_is_not_shadowed_by_the_id_route(
    admin_client: AsyncClient,
):
    response = await admin_client.get("/api/admin/candidates/list")
    assert response.status_code == 200
    assert response.json() == {"items": [], "next_cursor": None}


@pytest.mark.asyncio
async def test_candidate_list_rejects_bad_input(admin_client: AsyncClient):
    assert (
        await admin_client.get("/api/admin/candidates/list", params={"cursor": "x"})
    ).status_code == 400
    assert (
        await admin_client.get("/api/admin/candidates/list", params={"sort": "email"})
    ).status_code == 422
    assert (
        await admin_client.get("/api/admin/candidates/list", params={"stage": "NOPE"})
    ).status_code == 422


@pytest.mark.asyncio
async def test_candidate_list_forbids_a_company_and_a_candidate(
    company_role_client: AsyncClient,
):
    response = await company_role_client.get("/api/admin/candidates/list")
    assert response.status_code == 403


@pytest.mark.asyncio
async def test_candidate_list_forbids_a_candidate_role(
    candidate_role_client: AsyncClient,
):
    response = await candidate_role_client.get("/api/admin/candidates/list")
    assert response.status_code == 403


@pytest.mark.asyncio
async def test_candidate_list_requires_a_login(public_client: AsyncClient):
    response = await public_client.get("/api/admin/candidates/list")
    assert response.status_code == 401
