"""API tests for GET /api/admin/jobs/application-counts."""

from datetime import datetime, timedelta, timezone

import pytest
from httpx import AsyncClient
from sqlalchemy import update

from rs_shared.enums import ApplicationStatus
from rs_shared.models import Application, CandidateProfile, Job

URL = "/api/admin/jobs/application-counts"


@pytest.mark.asyncio
async def test_requires_auth(unauthenticated_client: AsyncClient):
    assert (await unauthenticated_client.get(URL)).status_code == 401


@pytest.mark.asyncio
async def test_candidate_forbidden(candidate_role_client: AsyncClient):
    assert (await candidate_role_client.get(URL)).status_code == 403


@pytest.mark.asyncio
async def test_company_forbidden(company_role_client: AsyncClient):
    assert (await company_role_client.get(URL)).status_code == 403


@pytest.mark.asyncio
async def test_route_not_captured_by_job_id(admin_client: AsyncClient):
    """/jobs/application-counts must not resolve as /jobs/{job_id} (422)."""
    response = await admin_client.get(URL)
    assert response.status_code == 200
    assert response.json() == []


@pytest.mark.asyncio
async def test_admin_gets_counts_shape(
    admin_client: AsyncClient, published_job: Job, session
):
    candidate = CandidateProfile(
        full_name="Dana Levi", email="dana@example.com", phone="050-0000000"
    )
    session.add(candidate)
    await session.flush()
    session.add(
        Application(
            job_id=published_job.id,
            candidate_id=candidate.id,
            status=ApplicationStatus.PENDING_ADMIN_REVIEW,
        )
    )
    await session.commit()

    response = await admin_client.get(URL)

    assert response.status_code == 200
    [item] = response.json()
    assert item["job_id"] == published_job.id
    assert item["job_status"] == "PUBLISHED"
    assert item["company_name"] == "Approved Company"
    assert item["company_id"] == published_job.company_id
    assert item["counts"]["PENDING_ADMIN_REVIEW"] == 1
    assert item["counts"]["OFFER"] == 0
    assert "WITHDRAWN" not in item["counts"]
    [new] = item["new_candidates"]
    assert new["full_name"] == "Dana Levi"
    assert set(new) == {"application_id", "candidate_id", "full_name", "applied_at"}
    # Just applied: the job still draws applicants.
    assert item["last_application_at"] == new["applied_at"]
    assert item["stale"] is False


@pytest.mark.asyncio
async def test_published_job_with_no_application_for_60_days_is_stale(
    admin_client: AsyncClient, published_job: Job, session
):
    """No application, published long ago: flagged so the home suggests closing it.

    The clock is published_at (the job went live), not created_at."""
    long_ago = datetime.now(timezone.utc) - timedelta(days=61)
    await session.execute(
        update(Job)
        .where(Job.id == published_job.id)  # pyright: ignore[reportArgumentType]
        .values(created_at=long_ago, published_at=long_ago)
    )
    await session.commit()

    response = await admin_client.get(URL)

    assert response.status_code == 200
    [item] = response.json()
    assert item["job_id"] == published_job.id
    assert item["last_application_at"] is None
    assert item["stale"] is True
