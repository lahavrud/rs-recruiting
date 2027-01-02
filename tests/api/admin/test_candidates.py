"""Integration tests for admin candidate management endpoints."""

from datetime import datetime, timezone
from unittest.mock import AsyncMock, patch

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from rs_shared.models import AuditLog, CandidateProfile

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
    from datetime import datetime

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
async def test_get_candidate_response_includes_admin_fields(
    admin_client: AsyncClient, candidate_profile: CandidateProfile
):
    """The person's read includes the derived admin fields."""
    response = await admin_client.get(f"/api/admin/candidates/{candidate_profile.id}")
    assert response.status_code == 200
    item = response.json()
    assert "has_account" in item
    assert "is_deleted" in item
    assert "user_email" in item
    assert "user_is_active" in item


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
