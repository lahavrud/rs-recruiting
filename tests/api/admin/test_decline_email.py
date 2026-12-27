"""GET /api/admin/applications/{id}/decline-email: the decline email preview."""

from unittest.mock import AsyncMock, patch

import pytest
from httpx import AsyncClient

from rs_shared.models import Application, CandidateProfile, Job


@pytest.mark.asyncio
async def test_decline_email_preview_renders_the_real_email(
    admin_client: AsyncClient,
    application: Application,
    candidate_profile: CandidateProfile,
    published_job: Job,
):
    with patch(
        "rs_shared.services.admin.decline_email.queue_email", new_callable=AsyncMock
    ) as queued:
        response = await admin_client.get(
            f"/api/admin/applications/{application.id}/decline-email"
        )

    assert response.status_code == 200
    body = response.json()
    assert body["to"] == candidate_profile.email
    assert published_job.title in body["subject"]
    assert candidate_profile.full_name in body["html_body"]
    assert body["decline_emailed_at"] is None
    queued.assert_not_awaited()


@pytest.mark.asyncio
async def test_decline_email_preview_not_found(admin_client: AsyncClient):
    response = await admin_client.get("/api/admin/applications/99999/decline-email")
    assert response.status_code == 404
    assert response.json()["detail"] == "application_not_found"


@pytest.mark.asyncio
async def test_decline_email_preview_requires_admin(
    public_client: AsyncClient,
    application: Application,
):
    response = await public_client.get(
        f"/api/admin/applications/{application.id}/decline-email"
    )
    assert response.status_code == 401


@pytest.mark.asyncio
async def test_decline_email_preview_refuses_a_company(
    company_role_client: AsyncClient,
    application: Application,
):
    response = await company_role_client.get(
        f"/api/admin/applications/{application.id}/decline-email"
    )
    assert response.status_code == 403
