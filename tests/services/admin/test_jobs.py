"""Unit tests for the admin jobs CRUD service layer."""

from datetime import datetime, timedelta, timezone
from unittest.mock import AsyncMock, patch

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from rs_shared.core.services.email_optout import unsubscribe_token
from rs_shared.core.tasks import queue_email
from rs_shared.enums import ApplicationStatus, JobStatus
from rs_shared.models import (
    Application,
    AuditLog,
    CandidateProfile,
    CompanyProfile,
    Job,
)
from rs_shared.schemas import JobAdminCreate, JobAdminUpdate
from rs_shared.services.admin.jobs import (
    admin_create_job,
    delete_job,
    get_admin_job,
    list_jobs,
    update_job,
)
from rs_shared.services.admin.jobs_workflow import approve_job, reject_job
from rs_shared.services.exceptions import (
    CompanyNotFoundError,
    InvalidCursorError,
    JobNotFoundError,
)
from tests.conftest import audit_rows


def _payload(company_id: int, title: str = "Backend Engineer") -> JobAdminCreate:
    return JobAdminCreate(
        company_id=company_id,
        title=title,
        short_description="Short blurb for testing.",
        description="ניהול שרתים ופיתוח backend",
        requirements=[{"text": "3+ שנות ניסיון"}, {"text": "Req 2"}, {"text": "Req 3"}],
        location="תל אביב",
        salary_min=15000,
        salary_max=22000,
    )


# ── admin_create_job ──────────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_admin_create_job_published_by_default(
    session: AsyncSession, company_with_user: CompanyProfile
):
    job = await admin_create_job(_payload(company_with_user.id), session)
    await session.commit()

    assert job.id is not None
    assert job.status == JobStatus.PUBLISHED
    assert job.company_id == company_with_user.id


@pytest.mark.asyncio
async def test_admin_create_job_is_audited_with_its_status(
    session: AsyncSession, company_with_user: CompanyProfile
):
    """The status shows a job that went live without the approval step."""
    job = await admin_create_job(
        _payload(company_with_user.id), session, actor_user_id=3
    )
    await session.commit()

    [row] = await audit_rows("job.create")
    assert (row.target_type, row.target_id, row.actor_user_id) == ("job", job.id, 3)
    assert row.detail == "source=admin,status=PUBLISHED"


@pytest.mark.asyncio
async def test_admin_create_job_unknown_company(session: AsyncSession):
    with pytest.raises(CompanyNotFoundError):
        await admin_create_job(_payload(company_id=99999), session)


# ── update_job ────────────────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_update_job_partial_keeps_unset_fields(
    session: AsyncSession, company_with_user: CompanyProfile
):
    created = await admin_create_job(_payload(company_with_user.id), session)
    await session.commit()

    updated = await update_job(
        created.id,
        JobAdminUpdate(title="Senior Backend Engineer", status=JobStatus.CLOSED),
        session,
    )
    await session.commit()

    assert updated.title == "Senior Backend Engineer"
    assert updated.status == JobStatus.CLOSED
    assert updated.description == created.description  # untouched
    assert updated.location == created.location  # untouched


@pytest.mark.asyncio
async def test_update_job_not_found(session: AsyncSession):
    with pytest.raises(JobNotFoundError):
        await update_job(99999, JobAdminUpdate(title="anything"), session)


_PATCH_EMAIL = "rs_shared.services.admin._job_close.queue_email"


@pytest.fixture
def outbox_writes():
    """Record every email any service module tries to write to the outbox.

    Patches the single sink every ``queue_email`` ends in (``insert_email``),
    not one importing module's alias, so an email from any path is seen. The
    autouse ``mock_enqueue_email`` fixture stubs ``queue_email`` in
    ``_job_close``; restore the real one there so the candidates' emails reach
    the sink too. Returns the recipient addresses, in order.
    """
    with (
        patch(_PATCH_EMAIL, new=queue_email),
        patch(
            "rs_shared.core.services.email_outbox.insert_email",
            new_callable=AsyncMock,
            return_value=None,  # None = "deduped": no SQS nudge is deferred
        ) as sink,
    ):

        class _Writes:
            @property
            def recipients(self) -> list[str]:
                return [c.kwargs["to"] for c in sink.call_args_list]

        yield _Writes()


@pytest.mark.asyncio
async def test_update_job_field_edit_emails_no_one(
    session: AsyncSession, company_with_user: CompanyProfile, outbox_writes
):
    created = await admin_create_job(_payload(company_with_user.id), session)
    await session.commit()

    assert company_with_user.user_id is not None  # a real company user exists
    await update_job(
        created.id,
        JobAdminUpdate(title="Updated Title", location="חיפה"),
        session,
    )
    await session.commit()

    assert outbox_writes.recipients == []


# ── delete_job ────────────────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_delete_job_cascades_applications_keeps_candidate(
    session: AsyncSession, company_with_user: CompanyProfile
):
    job_id = (await admin_create_job(_payload(company_with_user.id), session)).id
    candidate = CandidateProfile(
        full_name="Tester", email="cand@test.com", phone="050-1111111"
    )
    session.add(candidate)
    await session.flush()
    session.add(
        Application(
            job_id=job_id,
            candidate_id=candidate.id,
            status=ApplicationStatus.PENDING_ADMIN_REVIEW,
        )
    )
    await session.commit()

    await delete_job(job_id, session)
    await session.commit()

    job_row = await session.execute(
        select(Job).where(Job.id == job_id)  # pyright: ignore[reportArgumentType]
    )
    assert job_row.scalar_one_or_none() is None

    app_row = await session.execute(
        select(Application).where(Application.job_id == job_id)  # pyright: ignore[reportArgumentType]
    )
    assert app_row.scalar_one_or_none() is None

    candidate_row = await session.execute(
        select(CandidateProfile).where(CandidateProfile.id == candidate.id)  # pyright: ignore[reportArgumentType]
    )
    assert candidate_row.scalar_one() is not None  # candidate survives

    # Each cascaded application leaves its own delete row, tied to the candidate.
    [row] = await _audit_rows(session, "application.delete")
    assert row.detail == (
        f"job_id={job_id},candidate_id={candidate.id},"
        "status=PENDING_ADMIN_REVIEW,cause=job_delete"
    )


@pytest.mark.asyncio
async def test_delete_job_not_found(session: AsyncSession):
    with pytest.raises(JobNotFoundError):
        await delete_job(99999, session)


# ── close published job ───────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_close_published_job_emails_candidates_not_company(
    session: AsyncSession,
    company_with_user: CompanyProfile,
    make_application,
    outbox_writes,
):
    """Closing sweeps and notifies the candidates; the company gets nothing."""
    created = await admin_create_job(_payload(company_with_user.id), session)
    app = await make_application(session, created.id, "cand@test.com")
    await session.commit()

    await update_job(
        created.id,
        JobAdminUpdate(status=JobStatus.CLOSED, title="New Title"),
        session,
        actor_user_id=1,
    )
    await session.commit()

    assert outbox_writes.recipients == ["cand@test.com"]
    await session.refresh(app)
    assert app.status == ApplicationStatus.JOB_CLOSED


@pytest.mark.asyncio
async def test_status_change_out_of_pending_approval_emails_company_nothing(
    session: AsyncSession, company_with_user: CompanyProfile, outbox_writes
):
    job = Job(
        company_id=company_with_user.id,
        title="Pending Role",
        short_description="x",
        description="x",
        requirements=[{"text": "x"}, {"text": "y"}, {"text": "z"}],
        location="x",
        status=JobStatus.PENDING_APPROVAL,
        salary_min=10000,
        salary_max=20000,
    )
    session.add(job)
    await session.commit()

    await update_job(job.id, JobAdminUpdate(status=JobStatus.PUBLISHED), session)
    await session.commit()

    assert outbox_writes.recipients == []


@pytest.mark.asyncio
async def test_close_published_job_transitions_active_applications(
    session: AsyncSession, company_with_user: CompanyProfile, make_application
):
    job_id = (await admin_create_job(_payload(company_with_user.id), session)).id
    await session.flush()

    app_new = await make_application(
        session, job_id, "new@test.com", ApplicationStatus.PENDING_ADMIN_REVIEW
    )
    app_approved = await make_application(
        session, job_id, "approved@test.com", ApplicationStatus.APPROVED_BY_ADMIN
    )
    app_rejected = await make_application(
        session, job_id, "rejected@test.com", ApplicationStatus.REJECTED_BY_ADMIN
    )
    await session.commit()

    with (
        patch(_PATCH_EMAIL, new_callable=AsyncMock),
    ):
        await update_job(
            job_id,
            JobAdminUpdate(status=JobStatus.CLOSED),
            session,
        )
        await session.commit()

    await session.refresh(app_new)
    await session.refresh(app_approved)
    await session.refresh(app_rejected)

    assert app_new.status == ApplicationStatus.JOB_CLOSED
    assert app_approved.status == ApplicationStatus.JOB_CLOSED
    assert app_rejected.status == ApplicationStatus.REJECTED_BY_ADMIN  # untouched


@pytest.mark.asyncio
async def test_close_published_job_sends_candidate_emails(
    session: AsyncSession, company_with_user: CompanyProfile, make_application
):
    job_id = (await admin_create_job(_payload(company_with_user.id), session)).id
    await session.flush()

    await make_application(session, job_id, "c1@test.com")
    await make_application(session, job_id, "c2@test.com")
    await session.commit()

    with (
        patch(_PATCH_EMAIL, new_callable=AsyncMock) as mock_email,
    ):
        await update_job(
            job_id,
            JobAdminUpdate(status=JobStatus.CLOSED),
            session,
        )
        await session.commit()

    recipients = {c.kwargs["to"] for c in mock_email.call_args_list}
    assert "c1@test.com" in recipients
    assert "c2@test.com" in recipients


@pytest.mark.asyncio
async def test_close_published_job_records_audit_events(
    session: AsyncSession, company_with_user: CompanyProfile, make_application
):
    from rs_shared.models import AuditLog

    job_id = (await admin_create_job(_payload(company_with_user.id), session)).id
    await session.flush()

    app1 = await make_application(session, job_id, "audit1@test.com")
    app2 = await make_application(
        session, job_id, "audit2@test.com", ApplicationStatus.APPROVED_BY_ADMIN
    )
    await session.commit()

    with (
        patch(_PATCH_EMAIL, new_callable=AsyncMock),
    ):
        await update_job(
            job_id,
            JobAdminUpdate(status=JobStatus.CLOSED),
            session,
            actor_user_id=42,
        )
        await session.commit()

    rows = list(
        (
            await session.execute(
                select(AuditLog).where(
                    AuditLog.target_type == "Application",  # pyright: ignore[reportArgumentType]
                    AuditLog.action == "application.status_change",  # pyright: ignore[reportArgumentType]
                )
            )
        )
        .scalars()
        .all()
    )
    assert len(rows) == 2
    target_ids = {r.target_id for r in rows}
    assert app1.id in target_ids
    assert app2.id in target_ids
    assert all(r.actor_user_id == 42 for r in rows)
    # "FROM->TO" like every other status change, so the timeline badges parse it.
    assert {r.target_id: r.detail for r in rows} == {
        app1.id: "PENDING_ADMIN_REVIEW->JOB_CLOSED",
        app2.id: "APPROVED_BY_ADMIN->JOB_CLOSED",
    }


@pytest.mark.asyncio
async def test_non_published_to_closed_cascades(
    session: AsyncSession, company_with_user: CompanyProfile, make_application
):
    """Closing from PENDING_APPROVAL still sweeps active applications.

    The cascade gates on *entering* CLOSED, not on leaving PUBLISHED — an
    application can outlive the PUBLISHED status (see the round-trip test
    below), and a skipped sweep has no second chance.
    """
    job = Job(
        company_id=company_with_user.id,
        title="Pending Role",
        short_description="x",
        description="x",
        requirements=[{"text": "x"}, {"text": "y"}, {"text": "z"}],
        location="x",
        status=JobStatus.PENDING_APPROVAL,
        salary_min=10000,
        salary_max=20000,
    )
    session.add(job)
    await session.flush()
    app = await make_application(session, job.id, "p@test.com")
    await session.commit()

    with (
        patch(_PATCH_EMAIL, new_callable=AsyncMock),
    ):
        await update_job(job.id, JobAdminUpdate(status=JobStatus.CLOSED), session)
        await session.commit()

    await session.refresh(app)
    assert app.status == ApplicationStatus.JOB_CLOSED


@pytest.mark.asyncio
async def test_closing_never_published_job_sweeps_and_emails_company_nothing(
    session: AsyncSession,
    company_with_user: CompanyProfile,
    make_application,
    outbox_writes,
):
    """Sweeping is broader than announcing.

    Closing out of PENDING_APPROVAL sweeps the applications like any other
    close, and the company is emailed nothing.
    """
    job = Job(
        company_id=company_with_user.id,
        title="Never Published",
        short_description="x",
        description="x",
        requirements=[{"text": "x"}, {"text": "y"}, {"text": "z"}],
        location="x",
        status=JobStatus.PENDING_APPROVAL,
        salary_min=10000,
        salary_max=20000,
    )
    session.add(job)
    await session.flush()
    app = await make_application(session, job.id, "pending@test.com")
    await session.commit()

    await update_job(job.id, JobAdminUpdate(status=JobStatus.CLOSED), session)
    await session.commit()

    assert outbox_writes.recipients == ["pending@test.com"]

    await session.refresh(app)
    assert app.status == ApplicationStatus.JOB_CLOSED


@pytest.mark.asyncio
async def test_published_to_pending_to_closed_cascades(
    session: AsyncSession, company_with_user: CompanyProfile, make_application
):
    """PUBLISHED → PENDING_APPROVAL → CLOSED must not strand applications.

    The application is created while the job is PUBLISHED and survives the hop
    back to PENDING_APPROVAL; the close then has to sweep it even though the
    immediately-preceding status was not PUBLISHED.
    """
    job_id = (await admin_create_job(_payload(company_with_user.id), session)).id
    await session.flush()
    app = await make_application(session, job_id, "roundtrip@test.com")
    await session.commit()

    with (
        patch(_PATCH_EMAIL, new_callable=AsyncMock),
    ):
        await update_job(
            job_id, JobAdminUpdate(status=JobStatus.PENDING_APPROVAL), session
        )
        await session.commit()

        await session.refresh(app)
        assert app.status == ApplicationStatus.PENDING_ADMIN_REVIEW  # still active

        await update_job(job_id, JobAdminUpdate(status=JobStatus.CLOSED), session)
        await session.commit()

    await session.refresh(app)
    assert app.status == ApplicationStatus.JOB_CLOSED


@pytest.mark.asyncio
async def test_reclosing_closed_job_does_not_refire_cascade(
    session: AsyncSession, company_with_user: CompanyProfile, make_application
):
    """CLOSED → CLOSED is a no-op — no duplicate emails, no duplicate audit rows."""
    job_id = (await admin_create_job(_payload(company_with_user.id), session)).id
    await session.flush()
    await make_application(session, job_id, "once@test.com")
    await session.commit()

    with (
        patch(_PATCH_EMAIL, new_callable=AsyncMock) as mock_email,
    ):
        await update_job(job_id, JobAdminUpdate(status=JobStatus.CLOSED), session)
        await session.commit()
        assert mock_email.call_count == 1

        await update_job(job_id, JobAdminUpdate(status=JobStatus.CLOSED), session)
        await session.commit()

    assert mock_email.call_count == 1  # unchanged by the second close


@pytest.mark.asyncio
async def test_close_skips_email_for_tombstoned_candidate(
    session: AsyncSession, company_with_user: CompanyProfile, make_application
):
    """Deleted candidates are swept and audited, but never emailed.

    ``scrub_candidate_pii`` rewrites the address to ``deleted-{id}@deleted``,
    which cannot be delivered — sending would be a guaranteed hard bounce.
    """
    from rs_shared.models import AuditLog
    from rs_shared.services.utils.candidate_profiles import scrub_candidate_pii

    job_id = (await admin_create_job(_payload(company_with_user.id), session)).id
    await session.flush()

    live_app = await make_application(session, job_id, "live@test.com")
    deleted_app = await make_application(session, job_id, "gone@test.com")

    deleted_candidate = await session.get(CandidateProfile, deleted_app.candidate_id)
    assert deleted_candidate is not None
    scrub_candidate_pii(deleted_candidate)
    await session.commit()

    with (
        patch(_PATCH_EMAIL, new_callable=AsyncMock) as mock_email,
    ):
        await update_job(
            job_id,
            JobAdminUpdate(status=JobStatus.CLOSED),
            session,
            actor_user_id=7,
        )
        await session.commit()

    recipients = {c.kwargs["to"] for c in mock_email.call_args_list}
    assert recipients == {"live@test.com"}
    assert not any(r.endswith("@deleted") for r in recipients)

    # The transition and the audit trail still cover the tombstoned row —
    # only the email is suppressed.
    await session.refresh(live_app)
    await session.refresh(deleted_app)
    assert live_app.status == ApplicationStatus.JOB_CLOSED
    assert deleted_app.status == ApplicationStatus.JOB_CLOSED

    audited_ids = {
        r.target_id
        for r in (
            await session.execute(
                select(AuditLog).where(
                    AuditLog.target_type == "Application",  # pyright: ignore[reportArgumentType]
                    AuditLog.action == "application.status_change",  # pyright: ignore[reportArgumentType]
                )
            )
        )
        .scalars()
        .all()
    }
    assert {live_app.id, deleted_app.id} <= audited_ids


# ── closed_at retention anchor ────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_close_stamps_closed_at(
    session: AsyncSession, company_with_user: CompanyProfile
):
    job_id = (await admin_create_job(_payload(company_with_user.id), session)).id
    await session.commit()

    job = await session.get(Job, job_id)
    assert job is not None
    assert job.closed_at is None  # published job has never closed

    with (
        patch(_PATCH_EMAIL, new_callable=AsyncMock),
    ):
        await update_job(job_id, JobAdminUpdate(status=JobStatus.CLOSED), session)
        await session.commit()

    await session.refresh(job)
    assert job.closed_at is not None


@pytest.mark.asyncio
async def test_editing_closed_job_does_not_move_closed_at(
    session: AsyncSession, company_with_user: CompanyProfile
):
    """The retention anchor must survive later edits — that is the whole point.

    ``updated_at`` moves on every edit; ``closed_at`` must not, or the purge
    window silently restarts for everyone who applied to the job.
    """
    job_id = (await admin_create_job(_payload(company_with_user.id), session)).id
    await session.commit()

    with (
        patch(_PATCH_EMAIL, new_callable=AsyncMock),
    ):
        await update_job(job_id, JobAdminUpdate(status=JobStatus.CLOSED), session)
        await session.commit()

    job = await session.get(Job, job_id)
    assert job is not None
    closed_at = job.closed_at
    updated_at = job.updated_at

    await update_job(job_id, JobAdminUpdate(title="Corrected Title"), session)
    await session.commit()

    await session.refresh(job)
    assert job.closed_at == closed_at  # anchor held
    assert job.updated_at > updated_at  # the edit did land


@pytest.mark.asyncio
async def test_reopening_clears_closed_at(
    session: AsyncSession, company_with_user: CompanyProfile
):
    """A stale anchor must not outlive the CLOSED status."""
    job_id = (await admin_create_job(_payload(company_with_user.id), session)).id
    await session.commit()

    with (
        patch(_PATCH_EMAIL, new_callable=AsyncMock),
    ):
        await update_job(job_id, JobAdminUpdate(status=JobStatus.CLOSED), session)
        await session.commit()

        job = await session.get(Job, job_id)
        assert job is not None
        assert job.closed_at is not None

        await update_job(job_id, JobAdminUpdate(status=JobStatus.PUBLISHED), session)
        await session.commit()

    await session.refresh(job)
    assert job.closed_at is None


@pytest.mark.asyncio
async def test_admin_create_job_as_closed_stamps_closed_at(
    session: AsyncSession, company_with_user: CompanyProfile
):
    """JobAdminCreate accepts any status — a job born CLOSED still needs an anchor."""
    payload = _payload(company_with_user.id)
    payload.status = JobStatus.CLOSED
    created = await admin_create_job(payload, session)
    await session.commit()

    job = await session.get(Job, created.id)
    assert job is not None
    assert job.closed_at is not None


# ── list_jobs ─────────────────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_list_jobs_filters_by_status(
    session: AsyncSession, company_with_user: CompanyProfile
):
    base = datetime(2026, 1, 1, tzinfo=timezone.utc)
    for i, status in enumerate(
        [JobStatus.PUBLISHED, JobStatus.PUBLISHED, JobStatus.CLOSED]
    ):
        session.add(
            Job(
                company_id=company_with_user.id,
                title=f"Role {i}",
                short_description="Short blurb for testing.",
                description="x",
                requirements=[{"text": "x"}, {"text": "Req 2"}, {"text": "Req 3"}],
                location="x",
                status=status,
                created_at=base + timedelta(minutes=i),
                salary_min=15000,
                salary_max=25000,
            )
        )
    await session.commit()

    page = await list_jobs(session, status=JobStatus.PUBLISHED)
    assert {item.title for item in page.items} == {"Role 0", "Role 1"}
    assert page.next_cursor is None


@pytest.mark.asyncio
async def test_list_jobs_paginates_through_all(
    session: AsyncSession, company_with_user: CompanyProfile
):
    base = datetime(2026, 1, 1, tzinfo=timezone.utc)
    for i in range(15):
        session.add(
            Job(
                company_id=company_with_user.id,
                title=f"Role {i:02d}",
                short_description="Short blurb for testing.",
                description="x",
                requirements=[{"text": "x"}, {"text": "Req 2"}, {"text": "Req 3"}],
                location="x",
                status=JobStatus.PUBLISHED,
                created_at=base + timedelta(minutes=i),
                salary_min=15000,
                salary_max=25000,
            )
        )
    await session.commit()

    seen: list[str] = []
    cursor: str | None = None
    while True:
        page = await list_jobs(session, cursor=cursor, limit=5)
        seen.extend(item.title for item in page.items)
        if page.next_cursor is None:
            break
        cursor = page.next_cursor

    assert len(seen) == 15
    assert len(set(seen)) == 15
    # newest-first: last-created (Role 14) appears first
    assert seen[0] == "Role 14"
    assert seen[-1] == "Role 00"


@pytest.mark.asyncio
async def test_list_jobs_sort_by_name(
    session: AsyncSession, company_with_user: CompanyProfile
):
    """`sort="name"` orders by title."""
    for title in ["Charlie Role", "Alpha Role", "Bravo Role"]:
        session.add(
            Job(
                company_id=company_with_user.id,
                title=title,
                short_description="Short blurb for testing.",
                description="x",
                requirements=[{"text": "x"}, {"text": "Req 2"}, {"text": "Req 3"}],
                location="x",
                status=JobStatus.PUBLISHED,
                salary_min=15000,
                salary_max=25000,
            )
        )
    await session.commit()

    page = await list_jobs(session, sort="name", order="asc")
    assert [item.title for item in page.items] == [
        "Alpha Role",
        "Bravo Role",
        "Charlie Role",
    ]


@pytest.mark.asyncio
async def test_list_jobs_cursor_rejects_sort_change(
    session: AsyncSession, company_with_user: CompanyProfile
):
    base = datetime(2026, 1, 1, tzinfo=timezone.utc)
    for i in range(15):
        session.add(
            Job(
                company_id=company_with_user.id,
                title=f"Role {i:02d}",
                short_description="Short blurb for testing.",
                description="x",
                requirements=[{"text": "x"}, {"text": "Req 2"}, {"text": "Req 3"}],
                location="x",
                status=JobStatus.PUBLISHED,
                created_at=base + timedelta(minutes=i),
                salary_min=15000,
                salary_max=25000,
            )
        )
    await session.commit()

    page = await list_jobs(session, limit=10, sort="created_at")
    assert page.next_cursor is not None

    with pytest.raises(InvalidCursorError):
        await list_jobs(session, cursor=page.next_cursor, sort="name")


# ── audit ─────────────────────────────────────────────────────────────────────


async def _audit_rows(session: AsyncSession, action: str) -> list:
    from rs_shared.models import AuditLog

    rows = await session.execute(
        select(AuditLog).where(AuditLog.action == action)  # pyright: ignore[reportArgumentType]
    )
    return list(rows.scalars().all())


@pytest.mark.asyncio
async def test_update_job_audits_changed_field_names(
    session: AsyncSession, company_with_user: CompanyProfile
):
    created = await admin_create_job(_payload(company_with_user.id), session)
    await session.commit()

    await update_job(
        created.id,
        # location is unchanged, so only title is recorded.
        JobAdminUpdate(title="Staff Engineer", location=created.location),
        session,
        actor_user_id=company_with_user.user_id,
    )
    await session.commit()

    [row] = await _audit_rows(session, "job.update")
    assert (row.target_type, row.target_id) == ("job", created.id)
    assert row.detail == "fields=title"
    assert row.actor_user_id == company_with_user.user_id


@pytest.mark.asyncio
async def test_update_job_noop_writes_no_audit(
    session: AsyncSession, company_with_user: CompanyProfile
):
    created = await admin_create_job(_payload(company_with_user.id), session)
    await session.commit()

    await update_job(created.id, JobAdminUpdate(title=created.title), session)
    await session.commit()

    assert await _audit_rows(session, "job.update") == []


@pytest.mark.asyncio
async def test_delete_job_audits_with_title(
    session: AsyncSession, company_with_user: CompanyProfile
):
    created = await admin_create_job(_payload(company_with_user.id), session)
    await session.commit()

    await delete_job(created.id, session, actor_user_id=company_with_user.user_id)
    await session.commit()

    [row] = await _audit_rows(session, "job.delete")
    assert (row.target_type, row.target_id) == ("job", created.id)
    assert row.detail == f"title={created.title}"
    assert row.actor_user_id == company_with_user.user_id


@pytest.mark.asyncio
async def test_closing_job_sweeps_admin_stage_applications(
    session: AsyncSession, company_with_user: CompanyProfile, make_application
):
    """PENDING_CONTACT and IN_ADMIN_REVIEW are active: a job close ends them."""
    job_id = (await admin_create_job(_payload(company_with_user.id), session)).id
    await session.flush()
    contact = await make_application(
        session, job_id, "contact@test.com", ApplicationStatus.PENDING_CONTACT
    )
    review = await make_application(
        session, job_id, "review@test.com", ApplicationStatus.IN_ADMIN_REVIEW
    )
    await session.commit()

    with (
        patch(_PATCH_EMAIL, new_callable=AsyncMock),
    ):
        await update_job(job_id, JobAdminUpdate(status=JobStatus.CLOSED), session)
        await session.commit()

    await session.refresh(contact)
    await session.refresh(review)
    assert contact.status == ApplicationStatus.JOB_CLOSED
    assert review.status == ApplicationStatus.JOB_CLOSED


# ── get_admin_job ─────────────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_get_admin_job_company_with_account(
    session: AsyncSession, company_with_user: CompanyProfile, make_job
):
    """A company with a user: the job page may email it; its contact comes along."""
    assert company_with_user.id is not None
    job = make_job(company_with_user.id)
    session.add(job)
    await session.flush()

    detail = await get_admin_job(job.id, session)

    assert detail.id == job.id
    assert detail.company_name == "Test Company"
    assert detail.company_has_account is True
    assert detail.company_contact.name == "ישראל ישראלי"
    assert detail.company_contact.email == "company@test.com"
    assert detail.company_contact.phone == "0501234567"


@pytest.mark.asyncio
async def test_get_admin_job_company_without_account(session: AsyncSession, make_job):
    """An admin-created profile has no user: the page must not offer to email it."""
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
    job = make_job(company.id)
    session.add(job)
    await session.flush()

    detail = await get_admin_job(job.id, session)

    assert detail.company_has_account is False
    assert detail.company_contact.name == "דנה כהן"
    assert detail.company_contact.phone == "0527654321"
    assert detail.company_contact.email == "contact@orphan.test"


@pytest.mark.asyncio
async def test_get_admin_job_says_when_a_closed_job_closed(
    session: AsyncSession, company_with_user: CompanyProfile
):
    """The job page says when a closed job closed; an open one has no date."""
    job_id = (await admin_create_job(_payload(company_with_user.id), session)).id
    await session.commit()
    assert (await get_admin_job(job_id, session)).closed_at is None

    with patch(_PATCH_EMAIL, new_callable=AsyncMock):
        await update_job(job_id, JobAdminUpdate(status=JobStatus.CLOSED), session)
        await session.commit()
    session.expire_all()

    detail = await get_admin_job(job_id, session)
    job = await session.get(Job, job_id)
    assert job is not None
    assert detail.closed_at is not None
    assert detail.closed_at == job.closed_at


_PATCH_WORKFLOW_EMAIL = "rs_shared.services.admin.jobs_workflow.queue_email"


async def _close(session: AsyncSession, job_id: int) -> None:
    with patch(_PATCH_EMAIL, new_callable=AsyncMock):
        await update_job(job_id, JobAdminUpdate(status=JobStatus.CLOSED), session)
        await session.commit()


@pytest.mark.asyncio
async def test_a_job_closed_while_live_may_be_republished(
    session: AsyncSession, company_with_user: CompanyProfile
):
    """Admin-created as published, then closed: it was live, so it may go back."""
    job_id = (await admin_create_job(_payload(company_with_user.id), session)).id
    await session.commit()
    assert (await get_admin_job(job_id, session)).can_republish is False  # open

    await _close(session, job_id)

    assert (await get_admin_job(job_id, session)).can_republish is True
    # The edit's audit row keeps the status move next to the field names.
    row = (
        await session.execute(
            select(AuditLog).where(
                AuditLog.action == "job.update", AuditLog.target_id == job_id
            )
        )
    ).scalar_one()
    assert row.detail == "fields=status;status=PUBLISHED->CLOSED"


@pytest.mark.asyncio
async def test_an_approved_company_job_closed_later_may_be_republished(
    session: AsyncSession, company_with_user: CompanyProfile, make_job
):
    assert company_with_user.id is not None
    job = make_job(company_with_user.id)
    session.add(job)
    await session.commit()
    with patch(_PATCH_WORKFLOW_EMAIL, new_callable=AsyncMock):
        await approve_job(job.id, session)
        await session.commit()
    await _close(session, job.id)

    assert (await get_admin_job(job.id, session)).can_republish is True


@pytest.mark.asyncio
async def test_a_rejected_company_job_may_not_be_republished(
    session: AsyncSession, company_with_user: CompanyProfile, make_job
):
    """Rejected at approval it never went live: approval (which emails) decides."""
    assert company_with_user.id is not None
    job = make_job(company_with_user.id)
    session.add(job)
    await session.commit()
    with patch(_PATCH_WORKFLOW_EMAIL, new_callable=AsyncMock):
        await reject_job(job.id, session)
        await session.commit()

    detail = await get_admin_job(job.id, session)
    assert detail.status == JobStatus.CLOSED
    assert detail.can_republish is False


@pytest.mark.asyncio
async def test_a_job_closed_while_waiting_may_not_be_republished(
    session: AsyncSession, company_with_user: CompanyProfile
):
    """Even one that was live before it went back to waiting for approval."""
    job_id = (await admin_create_job(_payload(company_with_user.id), session)).id
    await session.commit()
    await update_job(job_id, JobAdminUpdate(status=JobStatus.PENDING_APPROVAL), session)
    await session.commit()
    await _close(session, job_id)

    assert (await get_admin_job(job_id, session)).can_republish is False


@pytest.mark.asyncio
async def test_a_closed_job_with_no_trail_is_live_only_if_a_candidate_applied(
    session: AsyncSession, company_with_user: CompanyProfile, make_job
):
    """No audit trail: a candidate's own application proves it was on the site."""
    assert company_with_user.id is not None
    job = make_job(company_with_user.id, JobStatus.CLOSED)
    session.add(job)
    await session.flush()
    person = CandidateProfile(
        user_id=None, full_name="דנה לוי", email="dana@example.test"
    )
    session.add(person)
    await session.flush()
    pushed = Application(
        job_id=job.id,
        candidate_id=person.id,
        status=ApplicationStatus.JOB_CLOSED,
        pushed_by_admin_id=1,
    )
    session.add(pushed)
    await session.commit()
    # Only an admin's push: that proves nothing.
    assert (await get_admin_job(job.id, session)).can_republish is False

    pushed.pushed_by_admin_id = None
    await session.commit()
    assert (await get_admin_job(job.id, session)).can_republish is True


async def _closed_job_with_an_own_application(
    session: AsyncSession, company_id: int, make_job, old_status_edits: int
) -> int:
    """A closed job a candidate applied to, whose status older code edited N times
    without recording the values ("fields=status")."""
    job = make_job(company_id, JobStatus.CLOSED)
    session.add(job)
    await session.flush()
    person = CandidateProfile(user_id=None, full_name="דנה לוי", email="d@example.test")
    session.add(person)
    await session.flush()
    session.add(
        Application(
            job_id=job.id, candidate_id=person.id, status=ApplicationStatus.JOB_CLOSED
        )
    )
    for _ in range(old_status_edits):
        session.add(
            AuditLog(
                actor_user_id=1,
                action="job.update",
                target_type="job",
                target_id=job.id,
                detail="fields=status",
            )
        )
    await session.commit()
    assert job.id is not None
    return job.id


@pytest.mark.asyncio
async def test_one_old_status_edit_was_the_close_so_an_application_still_proves_it(
    session: AsyncSession, company_with_user: CompanyProfile, make_job
):
    assert company_with_user.id is not None
    job_id = await _closed_job_with_an_own_application(
        session, company_with_user.id, make_job, old_status_edits=1
    )
    assert (await get_admin_job(job_id, session)).can_republish is True


@pytest.mark.asyncio
async def test_two_old_status_edits_leave_it_unknown_so_no_republish(
    session: AsyncSession, company_with_user: CompanyProfile, make_job
):
    """Published, back to waiting, then closed, all by older code: the application
    proves it was live once, not when it closed (review of #1356, S1)."""
    assert company_with_user.id is not None
    job_id = await _closed_job_with_an_own_application(
        session, company_with_user.id, make_job, old_status_edits=2
    )
    assert (await get_admin_job(job_id, session)).can_republish is False


async def _unrecorded_status_edit(
    session: AsyncSession, job_id: int, to: JobStatus | None = None
) -> None:
    """A status edit by older code: the audit row names the field, not the values."""
    if to is not None:
        job = await session.get(Job, job_id)
        assert job is not None
        job.status = to
    session.add(
        AuditLog(
            actor_user_id=1,
            action="job.update",
            target_type="job",
            target_id=job_id,
            detail="fields=status",
        )
    )
    await session.commit()


@pytest.mark.asyncio
async def test_a_recorded_close_from_waiting_decides_over_an_older_unrecorded_edit(
    session: AsyncSession, company_with_user: CompanyProfile
):
    """Live with an applicant, back to waiting by older code, then closed now: the
    close records PENDING_APPROVAL->CLOSED, so no republish (review of #1356, D1)."""
    job_id = (await admin_create_job(_payload(company_with_user.id), session)).id
    person = CandidateProfile(user_id=None, full_name="דנה לוי", email="w@example.test")
    session.add(person)
    await session.flush()
    session.add(
        Application(
            job_id=job_id, candidate_id=person.id, status=ApplicationStatus.JOB_CLOSED
        )
    )
    await session.commit()
    await _unrecorded_status_edit(session, job_id, JobStatus.PENDING_APPROVAL)
    await _close(session, job_id)

    assert (await get_admin_job(job_id, session)).can_republish is False


@pytest.mark.asyncio
async def test_a_recorded_close_from_live_decides_over_an_older_unrecorded_edit(
    session: AsyncSession, company_with_user: CompanyProfile
):
    """The mirror: the close records PUBLISHED->CLOSED, so republish, with no
    application to fall back on."""
    job_id = (await admin_create_job(_payload(company_with_user.id), session)).id
    await session.commit()
    await _unrecorded_status_edit(session, job_id)
    await _close(session, job_id)

    assert (await get_admin_job(job_id, session)).can_republish is True


@pytest.mark.asyncio
async def test_get_admin_job_not_found(session: AsyncSession):
    with pytest.raises(JobNotFoundError):
        await get_admin_job(99999, session)


# ── published_at: when the job last went live ─────────────────────────────────


@pytest.mark.asyncio
async def test_admin_create_job_as_published_stamps_published_at(
    session: AsyncSession, company_with_user: CompanyProfile
):
    created = await admin_create_job(_payload(company_with_user.id), session)
    await session.commit()

    job = await session.get(Job, created.id)
    assert job is not None
    assert job.published_at is not None


@pytest.mark.asyncio
async def test_admin_create_job_not_published_leaves_published_at_null(
    session: AsyncSession, company_with_user: CompanyProfile
):
    payload = _payload(company_with_user.id)
    payload.status = JobStatus.PENDING_APPROVAL
    created = await admin_create_job(payload, session)
    await session.commit()

    job = await session.get(Job, created.id)
    assert job is not None
    assert job.published_at is None


@pytest.mark.asyncio
async def test_reopening_restarts_published_at(
    session: AsyncSession, company_with_user: CompanyProfile
):
    """A reopened job is live from the reopen, not from its first publish."""
    job_id = (await admin_create_job(_payload(company_with_user.id), session)).id
    await session.commit()
    job = await session.get(Job, job_id)
    assert job is not None
    long_ago = datetime.now(timezone.utc) - timedelta(days=200)
    job.published_at = long_ago  # status unchanged: the value lands as written
    await session.commit()

    with patch(_PATCH_EMAIL, new_callable=AsyncMock):
        await update_job(job_id, JobAdminUpdate(status=JobStatus.CLOSED), session)
        await session.commit()
        await session.refresh(job)
        assert job.published_at is None  # not live while closed

        await update_job(job_id, JobAdminUpdate(status=JobStatus.PUBLISHED), session)
        await session.commit()

    await session.refresh(job)
    assert job.published_at is not None
    assert job.published_at > long_ago + timedelta(days=199)


@pytest.mark.asyncio
async def test_editing_published_job_does_not_move_published_at(
    session: AsyncSession, company_with_user: CompanyProfile
):
    """An edit is not a re-publish: only a status change into PUBLISHED is."""
    job_id = (await admin_create_job(_payload(company_with_user.id), session)).id
    await session.commit()
    job = await session.get(Job, job_id)
    assert job is not None
    published_at = job.published_at

    await update_job(
        job_id,
        JobAdminUpdate(title="Corrected Title", status=JobStatus.PUBLISHED),
        session,
    )
    await session.commit()

    await session.refresh(job)
    assert job.title == "Corrected Title"
    assert job.published_at == published_at


@pytest.mark.asyncio
async def test_close_email_carries_the_candidates_unsubscribe_link(
    session: AsyncSession, company_with_user: CompanyProfile, make_application
):
    """#1287: the job-closed email is a status email the candidate can stop."""
    job_id = (await admin_create_job(_payload(company_with_user.id), session)).id
    await session.flush()
    app = await make_application(session, job_id, "dana@test.com")
    await session.commit()

    with patch(_PATCH_EMAIL, new_callable=AsyncMock) as mock_email:
        await update_job(job_id, JobAdminUpdate(status=JobStatus.CLOSED), session)
        await session.commit()

    [call] = mock_email.call_args_list
    token = unsubscribe_token(app.candidate_id)
    assert call.kwargs["email_type"] == "job_closed_candidate"
    assert f"token={token}" in call.kwargs["headers"]["List-Unsubscribe"]
    assert f"/unsubscribe?token={token}" in call.kwargs["body"]
