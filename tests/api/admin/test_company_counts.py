"""API tests for GET /api/admin/companies/pending/count."""

from unittest.mock import patch

import pytest
from httpx import AsyncClient

URL = "/api/admin/companies/pending/count"


@pytest.mark.asyncio
async def test_requires_auth(unauthenticated_client: AsyncClient):
    assert (await unauthenticated_client.get(URL)).status_code == 401


@pytest.mark.asyncio
async def test_requires_admin_role(company_role_client: AsyncClient):
    assert (await company_role_client.get(URL)).status_code == 403


@pytest.mark.asyncio
async def test_pending_company_count_empty(admin_client: AsyncClient):
    response = await admin_client.get(URL)
    assert response.status_code == 200
    assert response.json() == {"count": 0}


@pytest.mark.asyncio
@patch("rs_shared.services.admin.company_approval.queue_email")
async def test_pending_company_count_drops_on_approval(
    mock_enqueue_email, admin_client: AsyncClient, company_user
):
    """A registered company counts until the admin approves it, even though it
    stays in the pending list until its owner activates the account."""
    mock_enqueue_email.return_value = "test-job-id"
    response = await admin_client.get(URL)
    assert response.json() == {"count": 1}

    approve = await admin_client.post(f"/api/admin/companies/{company_user.id}/approve")
    assert approve.status_code == 200

    response = await admin_client.get(URL)
    assert response.json() == {"count": 0}
    listed = await admin_client.get("/api/admin/companies/pending")
    assert [c["user"]["id"] for c in listed.json()["items"]] == [company_user.id]
