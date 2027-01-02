"""Tests for admin job approval endpoints."""

from unittest.mock import patch

import pytest
from httpx import AsyncClient
from sqlalchemy import select

from rs_shared.enums import JobStatus
from rs_shared.models import CompanyProfile, Job, User
from tests.conftest import TestSessionLocal, audit_rows


@pytest.mark.asyncio
@patch("rs_shared.services.admin.jobs_workflow.queue_email")
async def test_approve_job_success(
    mock_enqueue_email, admin_client: AsyncClient, pending_job: Job
):
    """Test successfully approving a job."""
    mock_enqueue_email.return_value = "test-job-id"
    response = await admin_client.post(f"/api/admin/jobs/{pending_job.id}/approve")
    assert response.status_code == 200

    data = response.json()
    assert data["id"] == pending_job.id
    assert data["status"] == "PUBLISHED"

    # Verify in database
    async with TestSessionLocal() as session:
        result = await session.execute(
            select(Job).where(Job.id == pending_job.id)  # pyright: ignore[reportArgumentType]
        )
        job = result.scalar_one()
        assert job.status == JobStatus.PUBLISHED

    # Verify email was sent
    mock_enqueue_email.assert_called_once()


@pytest.mark.asyncio
async def test_approve_job_not_found(admin_client: AsyncClient):
    """Test approving a non-existent job returns 404."""
    response = await admin_client.post("/api/admin/jobs/99999/approve")
    assert response.status_code == 404
    assert response.json()["detail"].endswith("_not_found")


@pytest.mark.asyncio
async def test_approve_job_already_published(
    admin_client: AsyncClient, company_profile: CompanyProfile
):
    """Test approving an already published job returns 400."""
    # Create a published job
    assert company_profile.id is not None
    async with TestSessionLocal() as session:
        job = Job(
            company_id=company_profile.id,
            title="Published Job",
            short_description="Short blurb for testing.",
            description="This is published",
            requirements=[{"text": "N/A"}, {"text": "Req 2"}, {"text": "Req 3"}],
            location="N/A",
            status=JobStatus.PUBLISHED,
            salary_min=15000,
            salary_max=25000,
        )
        session.add(job)
        await session.commit()
        await session.refresh(job)

    # Try to approve
    response = await admin_client.post(f"/api/admin/jobs/{job.id}/approve")
    assert response.status_code == 400
    assert response.json()["detail"].endswith("_not_pending")


@pytest.mark.asyncio
@patch("rs_shared.services.admin.jobs_workflow.queue_email")
async def test_reject_job_success(
    mock_enqueue_email, admin_client: AsyncClient, pending_job: Job
):
    """Test successfully rejecting a job."""
    mock_enqueue_email.return_value = "test-job-id"
    job_id = pending_job.id

    response = await admin_client.post(f"/api/admin/jobs/{job_id}/reject")
    assert response.status_code == 204

    # Verify job status is CLOSED
    async with TestSessionLocal() as session:
        result = await session.execute(
            select(Job).where(Job.id == job_id)  # pyright: ignore[reportArgumentType]
        )
        job = result.scalar_one()
        assert job.status == JobStatus.CLOSED

    # Verify email was sent
    mock_enqueue_email.assert_called_once()


@pytest.mark.asyncio
async def test_reject_job_not_found(admin_client: AsyncClient):
    """Test rejecting a non-existent job returns 404."""
    response = await admin_client.post("/api/admin/jobs/99999/reject")
    assert response.status_code == 404
    assert response.json()["detail"].endswith("_not_found")


@pytest.mark.asyncio
async def test_reject_job_already_published(
    admin_client: AsyncClient, company_profile: CompanyProfile
):
    """Test rejecting an already published job returns 400."""
    # Create a published job
    assert company_profile.id is not None
    async with TestSessionLocal() as session:
        job = Job(
            company_id=company_profile.id,
            title="Published Job",
            short_description="Short blurb for testing.",
            description="This is published",
            requirements=[{"text": "N/A"}, {"text": "Req 2"}, {"text": "Req 3"}],
            location="N/A",
            status=JobStatus.PUBLISHED,
            salary_min=15000,
            salary_max=25000,
        )
        session.add(job)
        await session.commit()
        await session.refresh(job)

    # Try to reject
    response = await admin_client.post(f"/api/admin/jobs/{job.id}/reject")
    assert response.status_code == 400
    assert response.json()["detail"].endswith("_not_pending")


@pytest.mark.asyncio
@patch("rs_shared.services.admin.jobs_workflow.queue_email")
async def test_contact_job_success(
    mock_enqueue_email, admin_client: AsyncClient, pending_job: Job
):
    """Test successfully sending a contact email for a job."""
    mock_enqueue_email.return_value = "test-job-id"
    response = await admin_client.post(
        f"/api/admin/jobs/{pending_job.id}/contact",
        json={"admin_note": "נא לעדכן את דרישות המשרה."},
    )
    assert response.status_code == 204
    mock_enqueue_email.assert_called_once()


@pytest.mark.asyncio
@patch("rs_shared.services.admin.jobs_workflow.queue_email")
async def test_contact_job_no_note(
    mock_enqueue_email, admin_client: AsyncClient, pending_job: Job
):
    """Test contact email with empty admin note (optional field)."""
    mock_enqueue_email.return_value = "test-job-id"
    response = await admin_client.post(
        f"/api/admin/jobs/{pending_job.id}/contact",
        json={"admin_note": ""},
    )
    assert response.status_code == 204
    mock_enqueue_email.assert_called_once()


@pytest.mark.asyncio
@patch("rs_shared.services.admin.jobs_workflow.queue_email")
async def test_contact_job_no_body(
    mock_enqueue_email, admin_client: AsyncClient, pending_job: Job
):
    """Test contact email with no request body (admin_note defaults to empty string)."""
    mock_enqueue_email.return_value = "test-job-id"
    response = await admin_client.post(
        f"/api/admin/jobs/{pending_job.id}/contact",
        json={},
    )
    assert response.status_code == 204
    mock_enqueue_email.assert_called_once()


@pytest.mark.asyncio
async def test_contact_job_not_found(admin_client: AsyncClient):
    """Test contacting a non-existent job returns 404."""
    response = await admin_client.post(
        "/api/admin/jobs/99999/contact",
        json={"admin_note": "test"},
    )
    assert response.status_code == 404
    assert response.json()["detail"].endswith("_not_found")


@pytest.mark.asyncio
@patch("rs_shared.services.admin.jobs_workflow.queue_email")
async def test_contact_job_works_for_published_job(
    mock_enqueue_email, admin_client: AsyncClient, company_profile: CompanyProfile
):
    """Test contact email works for any job status (not just pending)."""
    assert company_profile.id is not None
    async with TestSessionLocal() as session:
        job = Job(
            company_id=company_profile.id,
            title="Published Job",
            short_description="Short blurb for testing.",
            description="Description",
            requirements=[
                {"text": "Requirements"},
                {"text": "Req 2"},
                {"text": "Req 3"},
            ],
            location="Tel Aviv",
            status=JobStatus.PUBLISHED,
            salary_min=15000,
            salary_max=25000,
        )
        session.add(job)
        await session.commit()
        await session.refresh(job)

    mock_enqueue_email.return_value = "test-job-id"
    response = await admin_client.post(
        f"/api/admin/jobs/{job.id}/contact",
        json={"admin_note": "Follow-up on published job."},
    )
    assert response.status_code == 204
    mock_enqueue_email.assert_called_once()


@pytest.mark.asyncio
async def test_admin_job_endpoints_require_auth(unauthenticated_client: AsyncClient):
    """Admin job endpoints reject requests without an auth token."""
    response = await unauthenticated_client.get("/api/admin/jobs/1")
    assert response.status_code == 401

    response = await unauthenticated_client.post("/api/admin/jobs/1/approve")
    assert response.status_code == 401

    response = await unauthenticated_client.post("/api/admin/jobs/1/reject")
    assert response.status_code == 401

    response = await unauthenticated_client.post(
        "/api/admin/jobs/1/contact", json={"admin_note": ""}
    )
    assert response.status_code == 401


@pytest.mark.asyncio
async def test_admin_job_endpoints_require_admin_role(
    company_role_client: AsyncClient,
):
    """Admin job endpoints reject a COMPANY-role token with 403."""
    response = await company_role_client.get("/api/admin/jobs/1")
    assert response.status_code == 403
    assert "admin" in response.json()["detail"].lower()

    response = await company_role_client.post("/api/admin/jobs/1/approve")
    assert response.status_code == 403

    response = await company_role_client.post("/api/admin/jobs/1/reject")
    assert response.status_code == 403

    response = await company_role_client.post(
        "/api/admin/jobs/1/contact", json={"admin_note": ""}
    )
    assert response.status_code == 403


def _payload(company_id: int, **overrides) -> dict:
    base = {
        "company_id": company_id,
        "title": "QA Engineer",
        "short_description": "תפקיד QA בצוות פיתוח קטן",
        "description": "ביצוע בדיקות אוטומטיות ומאניאוליות",
        "requirements": [
            {"text": "ניסיון של 2 שנים לפחות"},
            {"text": "שליטה ב-Python"},
            {"text": "היכרות עם בדיקות אוטומטיות"},
        ],
        "tags": [],
        "location": "רמת גן",
        "salary_min": 14000,
        "salary_max": 20000,
    }
    base.update(overrides)
    return base


# ── POST /api/admin/jobs ──────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_create_job_defaults_to_published(
    admin_client: AsyncClient, company_profile: CompanyProfile
):
    response = await admin_client.post(
        "/api/admin/jobs", json=_payload(company_profile.id)
    )
    assert response.status_code == 201
    data = response.json()
    assert data["company_id"] == company_profile.id
    assert data["status"] == JobStatus.PUBLISHED.value
    assert data["title"] == "QA Engineer"


@pytest.mark.asyncio
async def test_create_job_with_explicit_status(
    admin_client: AsyncClient, company_profile: CompanyProfile
):
    response = await admin_client.post(
        "/api/admin/jobs",
        json=_payload(company_profile.id, status=JobStatus.PENDING_APPROVAL.value),
    )
    assert response.status_code == 201
    assert response.json()["status"] == JobStatus.PENDING_APPROVAL.value


@pytest.mark.asyncio
async def test_create_job_unknown_company_returns_404(admin_client: AsyncClient):
    response = await admin_client.post(
        "/api/admin/jobs", json=_payload(company_id=99999)
    )
    assert response.status_code == 404


@pytest.mark.asyncio
async def test_create_job_requires_admin(public_client: AsyncClient):
    response = await public_client.post("/api/admin/jobs", json=_payload(1))
    assert response.status_code == 401


# ── GET /api/admin/jobs/{id} ──────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_get_job_returns_any_status(admin_client: AsyncClient, pending_job: Job):
    response = await admin_client.get(f"/api/admin/jobs/{pending_job.id}")
    assert response.status_code == 200
    data = response.json()
    assert data["id"] == pending_job.id
    assert data["status"] == JobStatus.PENDING_APPROVAL.value


@pytest.mark.asyncio
async def test_get_job_says_whether_the_company_has_an_account(
    admin_client: AsyncClient, pending_job: Job
):
    response = await admin_client.get(f"/api/admin/jobs/{pending_job.id}")
    assert response.status_code == 200
    data = response.json()
    assert data["company_has_account"] is True
    assert set(data["company_contact"]) == {"name", "email", "phone"}
    assert data["company_contact"]["name"]


@pytest.mark.asyncio
async def test_get_job_not_found(admin_client: AsyncClient):
    response = await admin_client.get("/api/admin/jobs/99999")
    assert response.status_code == 404


# ── PUT /api/admin/jobs/{id} ──────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_update_job_partial(admin_client: AsyncClient, pending_job: Job):
    response = await admin_client.put(
        f"/api/admin/jobs/{pending_job.id}",
        json={"title": "Updated Title", "status": JobStatus.PUBLISHED.value},
    )
    assert response.status_code == 200
    data = response.json()
    assert data["title"] == "Updated Title"
    assert data["status"] == JobStatus.PUBLISHED.value
    # Untouched fields preserved
    assert data["description"] == pending_job.description


@pytest.mark.asyncio
async def test_update_job_not_found(admin_client: AsyncClient):
    response = await admin_client.put("/api/admin/jobs/99999", json={"title": "x"})
    assert response.status_code == 404


# ── DELETE /api/admin/jobs/{id} ───────────────────────────────────────────────


@pytest.mark.asyncio
async def test_delete_job_succeeds(admin_client: AsyncClient, pending_job: Job):
    response = await admin_client.delete(f"/api/admin/jobs/{pending_job.id}")
    assert response.status_code == 204

    # Subsequent GET returns 404
    follow_up = await admin_client.get(f"/api/admin/jobs/{pending_job.id}")
    assert follow_up.status_code == 404


@pytest.mark.asyncio
async def test_delete_job_not_found(admin_client: AsyncClient):
    response = await admin_client.delete("/api/admin/jobs/99999")
    assert response.status_code == 404


@pytest.mark.asyncio
async def test_create_job_is_audited_with_the_admin(
    admin_client: AsyncClient, admin_user: User, company_profile: CompanyProfile
):
    response = await admin_client.post(
        "/api/admin/jobs", json=_payload(company_profile.id)
    )

    assert response.status_code == 201
    [row] = await audit_rows("job.create")
    assert (row.target_id, row.actor_user_id) == (response.json()["id"], admin_user.id)


async def _orphan_company_job() -> Job:
    """A job of an admin-created company profile with no user account."""
    async with TestSessionLocal() as session:
        company = CompanyProfile(
            user_id=None,
            name="Orphan Ltd",
            company_id="987654321",
            address="רח׳ הדוגמה 2, חיפה",
            contact_email="contact@orphan.test",
            contact_first_name="דנה",
            contact_last_name="כהן",
            contact_mobile_phone="0527654321",
        )
        session.add(company)
        await session.flush()
        assert company.id is not None
        job = Job(
            company_id=company.id,
            title="Orphan Job",
            short_description="Short blurb for testing.",
            description="Description",
            requirements=[{"text": "Req 1"}, {"text": "Req 2"}, {"text": "Req 3"}],
            location="Haifa",
            status=JobStatus.PUBLISHED,
            salary_min=15000,
            salary_max=25000,
        )
        session.add(job)
        await session.commit()
        await session.refresh(job)
        return job


@pytest.mark.asyncio
async def test_get_job_of_company_without_account(admin_client: AsyncClient):
    job = await _orphan_company_job()
    response = await admin_client.get(f"/api/admin/jobs/{job.id}")
    assert response.status_code == 200
    data = response.json()
    assert data["company_has_account"] is False
    assert data["company_contact"] == {
        "name": "דנה כהן",
        "email": "contact@orphan.test",
        "phone": "0527654321",
    }


@pytest.mark.asyncio
@patch("rs_shared.services.admin.jobs_workflow.queue_email")
async def test_contact_job_company_without_account_is_409(
    mock_enqueue_email, admin_client: AsyncClient
):
    """Nothing is sent, and the admin is told why (never a silent 204)."""
    job = await _orphan_company_job()
    response = await admin_client.post(
        f"/api/admin/jobs/{job.id}/contact", json={"admin_note": "hello"}
    )
    assert response.status_code == 409
    assert response.json()["detail"] == "company_has_no_account"
    mock_enqueue_email.assert_not_called()
