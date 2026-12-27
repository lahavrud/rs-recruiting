"""Integration tests for admin application management endpoints."""

from unittest.mock import AsyncMock, patch

import pytest
from httpx import AsyncClient

from rs_shared.enums import ApplicationStatus
from rs_shared.models import Application, CandidateProfile, Job, User
from tests.conftest import TestSessionLocal, audit_rows

# ==================== GET /api/admin/applications ====================


@pytest.mark.asyncio
async def test_list_applications_requires_admin(public_client: AsyncClient):
    """Unauthenticated clients cannot access admin application endpoints."""
    response = await public_client.get("/api/admin/applications")
    assert response.status_code == 401


@pytest.mark.asyncio
async def test_list_applications_empty(admin_client: AsyncClient):
    """Returns an empty page envelope when no applications exist."""
    response = await admin_client.get("/api/admin/applications")
    assert response.status_code == 200
    assert response.json() == {"items": [], "next_cursor": None}


@pytest.mark.asyncio
async def test_list_applications_paginates_through_all(
    admin_client: AsyncClient, published_job: Job
):
    """Cursor walk over /api/admin/applications visits every row exactly once."""
    total = 7
    async with TestSessionLocal() as session:
        for i in range(total):
            candidate = CandidateProfile(
                full_name=f"Candidate {i:02d}",
                email=f"cand{i:02d}@test.com",
                phone="050-0000000",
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

    seen: set[int] = set()
    cursor: str | None = None
    pages = 0
    while True:
        params: dict[str, object] = {"limit": 3}
        if cursor is not None:
            params["cursor"] = cursor
        response = await admin_client.get("/api/admin/applications", params=params)
        assert response.status_code == 200
        body = response.json()
        seen.update(item["id"] for item in body["items"])
        pages += 1
        cursor = body["next_cursor"]
        if cursor is None:
            break

    assert len(seen) == total
    assert pages == 3  # 7 / 3 -> 3 pages


@pytest.mark.asyncio
async def test_list_applications_success(
    admin_client: AsyncClient,
    application: Application,
):
    """Returns applications with nested job and candidate details inside CursorPage."""
    response = await admin_client.get("/api/admin/applications")
    assert response.status_code == 200

    data = response.json()
    assert data["next_cursor"] is None
    items = data["items"]
    assert len(items) == 1
    assert items[0]["id"] == application.id
    assert items[0]["status"] == ApplicationStatus.PENDING_ADMIN_REVIEW
    assert items[0]["job"] is not None
    assert items[0]["candidate"] is not None


@pytest.mark.asyncio
async def test_list_applications_filter_by_status(
    admin_client: AsyncClient,
    application: Application,
    published_job: Job,
):
    """Filter by status returns only matching applications."""
    async with TestSessionLocal() as session:
        candidate2 = CandidateProfile(
            full_name="Second Candidate",
            email="second@test.com",
            phone="050-000-0000",
        )
        session.add(candidate2)
        await session.flush()
        app2 = Application(
            job_id=published_job.id,
            candidate_id=candidate2.id,
            status=ApplicationStatus.APPROVED_BY_ADMIN,
        )
        session.add(app2)
        await session.commit()

    new_resp = await admin_client.get(
        "/api/admin/applications?status=PENDING_ADMIN_REVIEW"
    )
    approved_resp = await admin_client.get(
        "/api/admin/applications?status=APPROVED_BY_ADMIN"
    )

    assert new_resp.status_code == 200
    assert all(a["status"] == "PENDING_ADMIN_REVIEW" for a in new_resp.json()["items"])
    assert approved_resp.status_code == 200
    assert all(
        a["status"] == "APPROVED_BY_ADMIN" for a in approved_resp.json()["items"]
    )


@pytest.mark.asyncio
async def test_list_applications_filter_by_job_id(
    admin_client: AsyncClient,
    application: Application,
):
    """Filter by job_id returns only applications for that job."""
    response = await admin_client.get(
        f"/api/admin/applications?job_id={application.job_id}"
    )
    assert response.status_code == 200
    items = response.json()["items"]
    assert len(items) == 1
    assert items[0]["job_id"] == application.job_id


@pytest.mark.asyncio
async def test_list_applications_invalid_cursor_returns_400(
    admin_client: AsyncClient,
):
    response = await admin_client.get(
        "/api/admin/applications", params={"cursor": "not-a-cursor"}
    )
    assert response.status_code == 400


@pytest.mark.asyncio
async def test_list_applications_sort_by_name(
    admin_client: AsyncClient, published_job: Job
):
    """`sort=name&order=asc` orders by the applying candidate's full name."""
    async with TestSessionLocal() as session:
        for name in ["Bob", "Alice"]:
            candidate = CandidateProfile(
                full_name=name, email=f"{name.lower()}@test.com", phone="050-0000000"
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

    response = await admin_client.get(
        "/api/admin/applications", params={"sort": "name", "order": "asc"}
    )
    assert response.status_code == 200
    names = [item["candidate"]["full_name"] for item in response.json()["items"]]
    assert names == ["Alice", "Bob"]


@pytest.mark.asyncio
# "score" was the AI ranking, removed with the embeddings.
@pytest.mark.parametrize("sort", ["bogus", "score"])
async def test_list_applications_invalid_sort_returns_422(
    admin_client: AsyncClient, sort: str
):
    response = await admin_client.get("/api/admin/applications", params={"sort": sort})
    assert response.status_code == 422


@pytest.mark.asyncio
async def test_list_applications_sort_by_status(
    admin_client: AsyncClient, published_job: Job
):
    """`sort=status&order=asc` groups NEW applications before a terminal
    status (needs-attention first)."""
    async with TestSessionLocal() as session:
        for name, status in [
            ("Closed App", ApplicationStatus.JOB_CLOSED),
            ("New App", ApplicationStatus.PENDING_ADMIN_REVIEW),
        ]:
            candidate = CandidateProfile(
                full_name=name, email=f"{name.lower()}@test.com", phone="050-0000000"
            )
            session.add(candidate)
            await session.flush()
            session.add(
                Application(
                    job_id=published_job.id, candidate_id=candidate.id, status=status
                )
            )
        await session.commit()

    response = await admin_client.get(
        "/api/admin/applications", params={"sort": "status", "order": "asc"}
    )
    assert response.status_code == 200
    statuses = [item["status"] for item in response.json()["items"]]
    assert statuses == ["PENDING_ADMIN_REVIEW", "JOB_CLOSED"]


@pytest.mark.asyncio
async def test_list_applications_cross_sort_status_then_date(
    admin_client: AsyncClient, published_job: Job
):
    """`sort=status&sort2=created_at` groups by status, then orders by date
    within each group."""
    async with TestSessionLocal() as session:
        for name, status in [
            ("Older New", ApplicationStatus.PENDING_ADMIN_REVIEW),
            ("Newer New", ApplicationStatus.PENDING_ADMIN_REVIEW),
            ("Closed", ApplicationStatus.JOB_CLOSED),
        ]:
            slug = name.lower().replace(" ", "")
            candidate = CandidateProfile(
                full_name=name, email=f"{slug}@test.com", phone="050-0000000"
            )
            session.add(candidate)
            await session.flush()
            session.add(
                Application(
                    job_id=published_job.id, candidate_id=candidate.id, status=status
                )
            )
        await session.commit()

    response = await admin_client.get(
        "/api/admin/applications",
        params={
            "sort": "status",
            "order": "asc",
            "sort2": "created_at",
            "order2": "desc",
        },
    )
    assert response.status_code == 200
    names = [item["candidate"]["full_name"] for item in response.json()["items"]]
    assert names == ["Newer New", "Older New", "Closed"]


# ==================== GET /api/admin/applications/{id} ====================


@pytest.mark.asyncio
async def test_get_application_success(
    admin_client: AsyncClient,
    application: Application,
    candidate_profile: CandidateProfile,
):
    """Returns full application detail with nested job and candidate."""
    response = await admin_client.get(f"/api/admin/applications/{application.id}")
    assert response.status_code == 200

    data = response.json()
    assert data["id"] == application.id
    assert data["status"] == ApplicationStatus.PENDING_ADMIN_REVIEW
    assert data["job"]["id"] == application.job_id
    assert data["candidate"]["email"] == candidate_profile.email


@pytest.mark.asyncio
async def test_get_application_not_found(admin_client: AsyncClient):
    """Returns 404 for a non-existent application."""
    response = await admin_client.get("/api/admin/applications/99999")
    assert response.status_code == 404
    assert response.json()["detail"] == "application_not_found"


@pytest.mark.asyncio
async def test_get_application_requires_admin(
    public_client: AsyncClient,
    application: Application,
):
    """Unauthenticated clients cannot access application detail."""
    response = await public_client.get(f"/api/admin/applications/{application.id}")
    assert response.status_code == 401


# ==================== GET /api/admin/applications/{id}/activity ====================


@pytest.mark.asyncio
async def test_get_application_activity_returns_status_changes(
    admin_client: AsyncClient,
    application: Application,
):
    """Status updates show up newest-first on the application's activity timeline."""
    await admin_client.put(
        f"/api/admin/applications/{application.id}/status",
        json={"status": "APPROVED_BY_ADMIN"},
    )
    await admin_client.put(
        f"/api/admin/applications/{application.id}/status",
        json={"status": "HIRED"},
    )

    response = await admin_client.get(
        f"/api/admin/applications/{application.id}/activity"
    )
    assert response.status_code == 200

    items = response.json()["items"]
    assert [item["action"] for item in items] == [
        "application.status_change",
        "application.status_change",
        "application.submitted",
    ]
    assert [item["detail"] for item in items] == [
        "APPROVED_BY_ADMIN->HIRED",
        "PENDING_ADMIN_REVIEW->APPROVED_BY_ADMIN",
        None,
    ]
    assert all(item["target_type"] == "Application" for item in items)


@pytest.mark.asyncio
async def test_get_application_activity_not_found(admin_client: AsyncClient):
    """Returns 404 for a non-existent application."""
    response = await admin_client.get("/api/admin/applications/99999/activity")
    assert response.status_code == 404
    assert response.json()["detail"] == "application_not_found"


@pytest.mark.asyncio
async def test_get_application_activity_requires_admin(
    public_client: AsyncClient,
    application: Application,
):
    """Unauthenticated clients cannot access the activity timeline."""
    response = await public_client.get(
        f"/api/admin/applications/{application.id}/activity"
    )
    assert response.status_code == 401


# ==================== PUT /api/admin/applications/{id}/status ====================


@pytest.mark.asyncio
async def test_update_application_status_success(
    admin_client: AsyncClient,
    application: Application,
):
    """Admin can update application status from NEW to APPROVED_BY_ADMIN."""
    response = await admin_client.put(
        f"/api/admin/applications/{application.id}/status",
        json={"status": "APPROVED_BY_ADMIN"},
    )
    assert response.status_code == 200

    data = response.json()
    assert data["id"] == application.id
    assert data["status"] == "APPROVED_BY_ADMIN"


@pytest.mark.asyncio
async def test_update_application_status_expected_status_matches(
    admin_client: AsyncClient,
    application: Application,
):
    """expected_status equal to the current status lets the change through."""
    response = await admin_client.put(
        f"/api/admin/applications/{application.id}/status",
        json={"status": "PENDING_CONTACT", "expected_status": application.status.value},
    )
    assert response.status_code == 200
    assert response.json()["status"] == "PENDING_CONTACT"


@pytest.mark.asyncio
async def test_update_application_status_expected_status_conflict(
    admin_client: AsyncClient,
    application: Application,
):
    """A stale expected_status is a 409 and nothing changes (an undo must not
    overwrite a later change)."""
    first = await admin_client.put(
        f"/api/admin/applications/{application.id}/status",
        json={"status": "PENDING_CONTACT"},
    )
    assert first.status_code == 200
    second = await admin_client.put(
        f"/api/admin/applications/{application.id}/status",
        json={"status": "IN_ADMIN_REVIEW"},
    )
    assert second.status_code == 200

    stale = await admin_client.put(
        f"/api/admin/applications/{application.id}/status",
        json={
            "status": application.status.value,
            "expected_status": "PENDING_CONTACT",
        },
    )
    assert stale.status_code == 409
    assert stale.json()["detail"] == "application_status_conflict"

    detail = await admin_client.get(f"/api/admin/applications/{application.id}")
    assert detail.json()["status"] == "IN_ADMIN_REVIEW"


@pytest.mark.asyncio
async def test_update_application_status_with_notes(
    admin_client: AsyncClient,
    application: Application,
):
    """Admin notes are stored alongside the status update."""
    response = await admin_client.put(
        f"/api/admin/applications/{application.id}/status",
        json={"status": "REJECTED_BY_ADMIN", "admin_notes": "Not a fit for this role"},
    )
    assert response.status_code == 200
    assert response.json()["admin_notes"] == "Not a fit for this role"
    assert response.json()["status"] == "REJECTED_BY_ADMIN"


@pytest.mark.asyncio
async def test_update_application_status_skips_intermediate_steps(
    admin_client: AsyncClient,
    application: Application,
):
    """Admin can fast-forward NEW → HIRED in one step."""
    response = await admin_client.put(
        f"/api/admin/applications/{application.id}/status",
        json={"status": "HIRED"},
    )
    assert response.status_code == 200
    assert response.json()["status"] == "HIRED"


@pytest.mark.asyncio
async def test_update_application_status_not_found(admin_client: AsyncClient):
    """Returns 404 when application does not exist."""
    response = await admin_client.put(
        "/api/admin/applications/99999/status",
        json={"status": "APPROVED_BY_ADMIN"},
    )
    assert response.status_code == 404


@pytest.mark.asyncio
async def test_update_application_status_requires_admin(
    public_client: AsyncClient,
    application: Application,
):
    """Unauthenticated clients cannot update application status."""
    response = await public_client.put(
        f"/api/admin/applications/{application.id}/status",
        json={"status": "APPROVED_BY_ADMIN"},
    )
    assert response.status_code == 401


@pytest.mark.asyncio
async def test_update_application_status_missing_status(
    admin_client: AsyncClient,
    application: Application,
):
    """Returns 422 when status field is missing from the request body."""
    response = await admin_client.put(
        f"/api/admin/applications/{application.id}/status",
        json={"admin_notes": "notes only, no status"},
    )
    assert response.status_code == 422


@pytest.mark.asyncio
async def test_admin_can_revert_terminal_status(
    admin_client: AsyncClient,
    application: Application,
):
    """Admin can revert from REJECTED back to APPROVED_BY_ADMIN — mis-click recovery."""
    await admin_client.put(
        f"/api/admin/applications/{application.id}/status",
        json={"status": "REJECTED_BY_ADMIN"},
    )

    response = await admin_client.put(
        f"/api/admin/applications/{application.id}/status",
        json={"status": "APPROVED_BY_ADMIN"},
    )
    assert response.status_code == 200
    assert response.json()["status"] == "APPROVED_BY_ADMIN"


@pytest.mark.asyncio
async def test_reopen_and_undo_queue_no_email(
    admin_client: AsyncClient,
    application: Application,
):
    """The job page's reopen and its undo: the decline queues the one rejection
    email; reopening and taking the reopen back (notify_candidate false) queue
    nothing more."""
    url = f"/api/admin/applications/{application.id}/status"
    with patch(
        "rs_shared.services.admin.decline_email.queue_email", new_callable=AsyncMock
    ) as queued:
        declined = await admin_client.put(url, json={"status": "REJECTED_BY_ADMIN"})
        assert declined.status_code == 200
        assert queued.await_count == 1

        reopened = await admin_client.put(
            url,
            json={
                "status": "PENDING_ADMIN_REVIEW",
                "expected_status": "REJECTED_BY_ADMIN",
            },
        )
        assert reopened.status_code == 200
        undone = await admin_client.put(
            url,
            json={
                "status": "REJECTED_BY_ADMIN",
                "expected_status": "PENDING_ADMIN_REVIEW",
                "notify_candidate": False,
            },
        )
        assert undone.status_code == 200
        assert undone.json()["status"] == "REJECTED_BY_ADMIN"
        assert queued.await_count == 1


@pytest.mark.asyncio
async def test_decline_without_email_is_audited_and_leaves_no_stamp(
    admin_client: AsyncClient,
    application: Application,
):
    """The decline step's "no email": nothing queued, no stamp, audited."""
    with patch(
        "rs_shared.services.admin.decline_email.queue_email", new_callable=AsyncMock
    ) as queued:
        response = await admin_client.put(
            f"/api/admin/applications/{application.id}/status",
            json={
                "status": "REJECTED_BY_ADMIN",
                "expected_status": "PENDING_ADMIN_REVIEW",
                "notify_candidate": False,
            },
        )

    assert response.status_code == 200
    assert response.json()["decline_emailed_at"] is None
    queued.assert_not_awaited()
    [row] = await audit_rows("application.status_change")
    assert row.detail == "PENDING_ADMIN_REVIEW->REJECTED_BY_ADMIN (no email)"


@pytest.mark.asyncio
async def test_decline_email_stamp_survives_a_reopen(
    admin_client: AsyncClient,
    application: Application,
):
    """A sent decline is stamped, and the reopened application still says so:
    that is what the job page's next decline step reads."""
    url = f"/api/admin/applications/{application.id}/status"
    declined = await admin_client.put(url, json={"status": "REJECTED_BY_ADMIN"})
    stamp = declined.json()["decline_emailed_at"]
    assert stamp is not None

    reopened = await admin_client.put(
        url,
        json={"status": "PENDING_ADMIN_REVIEW", "expected_status": "REJECTED_BY_ADMIN"},
    )
    assert reopened.json()["decline_emailed_at"] == stamp
    detail = await admin_client.get(f"/api/admin/applications/{application.id}")
    assert detail.json()["decline_emailed_at"] == stamp
    listed = await admin_client.get(
        "/api/admin/applications", params={"job_id": application.job_id}
    )
    assert [a["decline_emailed_at"] for a in listed.json()["items"]] == [stamp]


# ==================== PUT /api/admin/applications/{id}/notes ====================


@pytest.mark.asyncio
async def test_update_application_notes_persists_text(
    admin_client: AsyncClient,
    application: Application,
):
    """Notes endpoint stores the text without changing status."""
    response = await admin_client.put(
        f"/api/admin/applications/{application.id}/notes",
        json={"admin_notes": "good interview"},
    )
    assert response.status_code == 200
    data = response.json()
    assert data["admin_notes"] == "good interview"
    assert data["status"] == "PENDING_ADMIN_REVIEW"  # untouched


@pytest.mark.asyncio
async def test_update_application_notes_clears_to_null(
    admin_client: AsyncClient,
    application: Application,
):
    """Sending null clears the notes."""
    await admin_client.put(
        f"/api/admin/applications/{application.id}/notes",
        json={"admin_notes": "first pass"},
    )
    response = await admin_client.put(
        f"/api/admin/applications/{application.id}/notes",
        json={"admin_notes": None},
    )
    assert response.status_code == 200
    assert response.json()["admin_notes"] is None


@pytest.mark.asyncio
async def test_update_application_notes_not_found(admin_client: AsyncClient):
    response = await admin_client.put(
        "/api/admin/applications/99999/notes",
        json={"admin_notes": "x"},
    )
    assert response.status_code == 404


@pytest.mark.asyncio
async def test_update_application_notes_requires_admin(
    public_client: AsyncClient,
    application: Application,
):
    response = await public_client.put(
        f"/api/admin/applications/{application.id}/notes",
        json={"admin_notes": "x"},
    )
    assert response.status_code == 401


# ==================== DELETE /api/admin/applications/{id} ====================


@pytest.mark.asyncio
async def test_delete_application_success(
    admin_client: AsyncClient,
    application: Application,
):
    """Admin can delete an application; the record is removed from the DB."""
    response = await admin_client.delete(f"/api/admin/applications/{application.id}")
    assert response.status_code == 204

    # Confirm the record is gone
    get_response = await admin_client.get(f"/api/admin/applications/{application.id}")
    assert get_response.status_code == 404


@pytest.mark.asyncio
async def test_delete_application_is_audited(
    admin_client: AsyncClient,
    admin_user,
    application: Application,
):
    """The delete leaves an audit row with ids only, committed with the delete."""
    from sqlalchemy import select

    from rs_shared.models import AuditLog

    response = await admin_client.delete(f"/api/admin/applications/{application.id}")
    assert response.status_code == 204

    async with TestSessionLocal() as session:
        [row] = (
            (
                await session.execute(
                    select(AuditLog).where(AuditLog.action == "application.delete")  # pyright: ignore[reportArgumentType]
                )
            )
            .scalars()
            .all()
        )
    assert (row.target_type, row.target_id) == ("Application", application.id)
    assert row.actor_user_id == admin_user.id
    assert row.detail == (
        f"job_id={application.job_id},candidate_id={application.candidate_id},"
        "status=PENDING_ADMIN_REVIEW"
    )


@pytest.mark.asyncio
async def test_delete_application_not_found(admin_client: AsyncClient):
    """Returns 404 when application does not exist."""
    response = await admin_client.delete("/api/admin/applications/99999")
    assert response.status_code == 404


@pytest.mark.asyncio
async def test_delete_application_requires_admin(
    public_client: AsyncClient,
    application: Application,
):
    """Unauthenticated clients cannot delete applications."""
    response = await public_client.delete(f"/api/admin/applications/{application.id}")
    assert response.status_code == 401


# ==================== WITHDRAWN guard ====================


@pytest.mark.asyncio
async def test_update_status_on_withdrawn_returns_409(
    admin_client: AsyncClient,
    published_job: Job,
    candidate_profile: CandidateProfile,
):
    """Admin cannot change the status of a WITHDRAWN application."""
    async with TestSessionLocal() as session:
        withdrawn_app = Application(
            job_id=published_job.id,
            candidate_id=candidate_profile.id,
            status=ApplicationStatus.WITHDRAWN,
        )
        session.add(withdrawn_app)
        await session.commit()
        await session.refresh(withdrawn_app)

    response = await admin_client.put(
        f"/api/admin/applications/{withdrawn_app.id}/status",
        json={"status": "APPROVED_BY_ADMIN"},
    )
    assert response.status_code == 409
    assert response.json()["detail"] == "application_not_editable"


@pytest.mark.asyncio
async def test_update_status_on_withdrawn_does_not_change_db(
    admin_client: AsyncClient,
    published_job: Job,
    candidate_profile: CandidateProfile,
):
    """A rejected 409 must not mutate the application row."""
    async with TestSessionLocal() as session:
        withdrawn_app = Application(
            job_id=published_job.id,
            candidate_id=candidate_profile.id,
            status=ApplicationStatus.WITHDRAWN,
        )
        session.add(withdrawn_app)
        await session.commit()
        await session.refresh(withdrawn_app)

    await admin_client.put(
        f"/api/admin/applications/{withdrawn_app.id}/status",
        json={"status": "PENDING_ADMIN_REVIEW"},
    )

    async with TestSessionLocal() as session:
        from sqlalchemy import select as sa_select

        refreshed = (
            await session.execute(
                sa_select(Application).where(Application.id == withdrawn_app.id)
            )
        ).scalar_one()
    assert refreshed.status == ApplicationStatus.WITHDRAWN


@pytest.mark.asyncio
async def test_update_application_notes_is_audited_with_admin_and_ip(
    admin_client: AsyncClient, admin_user: User, application: Application
):
    response = await admin_client.put(
        f"/api/admin/applications/{application.id}/notes",
        json={"admin_notes": "call back"},
    )

    assert response.status_code == 200
    [row] = await audit_rows("application.notes_update")
    assert (row.target_id, row.actor_user_id, row.ip_address) == (
        application.id,
        admin_user.id,
        "127.0.0.1",
    )
