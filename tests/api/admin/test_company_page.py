"""API tests for GET /api/admin/companies/profile/{profile_id}/page."""

from collections.abc import Callable

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from rs_shared.enums import JobStatus
from rs_shared.models import CompanyProfile, Job


def _url(profile_id: int) -> str:
    return f"/api/admin/companies/profile/{profile_id}/page"


@pytest.mark.asyncio
async def test_requires_auth(unauthenticated_client: AsyncClient):
    assert (await unauthenticated_client.get(_url(1))).status_code == 401


@pytest.mark.asyncio
async def test_requires_admin_role(company_role_client: AsyncClient):
    assert (await company_role_client.get(_url(1))).status_code == 403


@pytest.mark.asyncio
async def test_unknown_company_is_404(admin_client: AsyncClient):
    assert (await admin_client.get(_url(999_999))).status_code == 404


@pytest.mark.asyncio
async def test_shape(
    admin_client: AsyncClient,
    session: AsyncSession,
    company_with_user: CompanyProfile,
    make_job: Callable[..., Job],
):
    assert company_with_user.id is not None
    job = make_job(company_with_user.id, JobStatus.PUBLISHED)
    session.add(job)
    await session.commit()

    response = await admin_client.get(_url(company_with_user.id))
    assert response.status_code == 200
    body = response.json()
    assert body["profile"]["id"] == company_with_user.id
    assert body["account"] == "active"
    assert [j["id"] for j in body["jobs"]] == [job.id]
    assert set(body["jobs"][0]) == {
        "id",
        "title",
        "status",
        "published_at",
        "created_at",
    }
    assert body["delete_impact"] == {"jobs": 1, "applications": 0, "users": 1}
