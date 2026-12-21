"""Unit tests for the admin jobs CRUD service layer."""

from datetime import datetime, timedelta, timezone
from unittest.mock import AsyncMock, patch

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from rs_shared.core.infrastructure.transactions import transactional
from rs_shared.enums import ApplicationStatus, JobStatus
from rs_shared.models import Application, CandidateProfile, CompanyProfile, Job
from rs_shared.schemas import JobAdminCreate, JobAdminUpdate
from rs_shared.services.admin.jobs import (
    admin_create_job,
    delete_job,
    list_jobs,
    update_job,
)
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


# Only the SQS enqueue is patched: defer_after_commit and transactional() run
# for real, so these tests also prove the embed is dispatched after the commit
# and never for a rolled-back write.
_PATCH_EMBED = "rs_shared.services.admin.jobs.enqueue_embed_job_task"


@pytest.mark.asyncio
async def test_admin_create_job_embeds_published_job(
    session: AsyncSession, company_with_user: CompanyProfile
):
    """Admin-created jobs skip approval, so creation is the only embed trigger."""
    with patch(_PATCH_EMBED, new_callable=AsyncMock) as mock_embed:
        async with transactional(session):
            job = await admin_create_job(_payload(company_with_user.id), session)
            mock_embed.assert_not_awaited()  # not before the commit

    mock_embed.assert_awaited_once_with(job.id)


@pytest.mark.asyncio
async def test_admin_create_job_rolled_back_is_never_embedded(
    session: AsyncSession, company_with_user: CompanyProfile
):
    """A hook registered inside a transaction that rolls back is discarded."""
    with patch(_PATCH_EMBED, new_callable=AsyncMock) as mock_embed:
        with pytest.raises(RuntimeError, match="boom"):
            async with transactional(session):
                await admin_create_job(_payload(company_with_user.id), session)
                raise RuntimeError("boom")

    mock_embed.assert_not_awaited()


@pytest.mark.asyncio
async def test_admin_create_job_skips_embed_when_not_published(
    session: AsyncSession, company_with_user: CompanyProfile
):
    payload = _payload(company_with_user.id)
    payload.status = JobStatus.PENDING_APPROVAL

    with patch(_PATCH_EMBED, new_callable=AsyncMock) as mock_embed:
        async with transactional(session):
            await admin_create_job(payload, session)

    mock_embed.assert_not_awaited()


@pytest.mark.asyncio
async def test_update_job_embeds_on_transition_to_published(
    session: AsyncSession, company_with_user: CompanyProfile
):
    """Publishing via an admin edit makes the job matchable for the first time,
    even though no embeddable text changed."""
    payload = _payload(company_with_user.id)
    payload.status = JobStatus.PENDING_APPROVAL
    created = await admin_create_job(payload, session)
    await session.commit()

    with (
        patch(_PATCH_EMBED, new_callable=AsyncMock) as mock_embed,
        # Silence the company notification this edit also triggers. It used to
        # be a defer_after_commit hook; it is now a queue_email call, so the
        # email itself is what gets patched out (see _PATCH_NOTIFY_EMAIL).
        patch(_PATCH_NOTIFY_EMAIL, new_callable=AsyncMock),
    ):
        async with transactional(session):
            await update_job(
                created.id,
                JobAdminUpdate(status=JobStatus.PUBLISHED),
                session,
            )

    mock_embed.assert_awaited_once_with(created.id)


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
# Company-notification emails (closure / generic update) are built in the
# sibling _job_emails module, which holds its own imports of these names.
_PATCH_NOTIFY_EMAIL = "rs_shared.services.admin._job_emails.queue_email"


@pytest.mark.asyncio
async def test_update_job_enqueues_email_on_real_change(
    session: AsyncSession, company_with_user: CompanyProfile
):
    created = await admin_create_job(_payload(company_with_user.id), session)
    await session.commit()

    with patch(_PATCH_NOTIFY_EMAIL, new_callable=AsyncMock) as mock_email:
        await update_job(
            created.id,
            JobAdminUpdate(title="Updated Title"),
            session,
        )
        await session.commit()

    mock_email.assert_called_once()
    call_kwargs = mock_email.call_args.kwargs
    assert call_kwargs["to"] == company_with_user.contact_email
    assert "עודכן" in call_kwargs["subject"]


@pytest.mark.asyncio
async def test_update_job_no_email_on_noop(
    session: AsyncSession, company_with_user: CompanyProfile
):
    created = await admin_create_job(_payload(company_with_user.id), session)
    await session.commit()

    with patch(_PATCH_NOTIFY_EMAIL, new_callable=AsyncMock) as mock_email:
        await update_job(
            created.id,
            JobAdminUpdate(title="Backend Engineer"),  # same as original
            session,
        )
        await session.commit()

    mock_email.assert_not_called()


@pytest.mark.asyncio
async def test_update_job_no_email_when_company_has_no_user(
    session: AsyncSession,
):
    orphan_company = CompanyProfile(
        name="Orphan Co",
        company_id="999",
        address="כתובת",
        contact_email="orphan@test.com",
        contact_first_name="א",
        contact_last_name="ב",
        contact_mobile_phone="0501234567",
    )
    session.add(orphan_company)
    await session.flush()

    created = await admin_create_job(_payload(orphan_company.id), session)
    await session.commit()

    with patch(_PATCH_NOTIFY_EMAIL, new_callable=AsyncMock) as mock_email:
        await update_job(
            created.id,
            JobAdminUpdate(title="New Title"),
            session,
        )
        await session.commit()

    mock_email.assert_not_called()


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
async def test_close_published_job_sends_company_closure_email(
    session: AsyncSession, company_with_user: CompanyProfile
):
    created = await admin_create_job(_payload(company_with_user.id), session)
    await session.commit()

    with patch(_PATCH_NOTIFY_EMAIL, new_callable=AsyncMock) as mock_email:
        await update_job(
            created.id,
            JobAdminUpdate(status=JobStatus.CLOSED),
            session,
            actor_user_id=1,
        )
        await session.commit()

    assert mock_email.call_count == 1
    kwargs = mock_email.call_args.kwargs
    assert kwargs["to"] == company_with_user.contact_email
    assert "נסגרה" in kwargs["subject"]
    assert "עודכן" not in kwargs["subject"]


@pytest.mark.asyncio
async def test_close_published_job_with_other_changes_sends_two_emails(
    session: AsyncSession, company_with_user: CompanyProfile
):
    """Closing AND editing other fields → closure email + generic fields email."""
    created = await admin_create_job(_payload(company_with_user.id), session)
    await session.commit()

    with patch(_PATCH_NOTIFY_EMAIL, new_callable=AsyncMock) as mock_email:
        await update_job(
            created.id,
            JobAdminUpdate(status=JobStatus.CLOSED, title="New Title"),
            session,
        )
        await session.commit()

    subjects = [c.kwargs["subject"] for c in mock_email.call_args_list]
    assert any("נסגרה" in s for s in subjects)
    assert any("עודכן" in s for s in subjects)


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
        patch(_PATCH_NOTIFY_EMAIL, new_callable=AsyncMock),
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
        patch(_PATCH_NOTIFY_EMAIL, new_callable=AsyncMock),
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
        patch(_PATCH_NOTIFY_EMAIL, new_callable=AsyncMock),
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
        patch(_PATCH_NOTIFY_EMAIL, new_callable=AsyncMock),
        patch(_PATCH_EMAIL, new_callable=AsyncMock),
    ):
        await update_job(job.id, JobAdminUpdate(status=JobStatus.CLOSED), session)
        await session.commit()

    await session.refresh(app)
    assert app.status == ApplicationStatus.JOB_CLOSED


@pytest.mark.asyncio
async def test_closing_never_published_job_sends_no_closure_email(
    session: AsyncSession, company_with_user: CompanyProfile, make_application
):
    """Sweeping is broader than announcing.

    The closure mail tells the company the job left the public board and that
    active candidates were notified. For a job closed straight out of
    PENDING_APPROVAL both claims are false, so it must not be sent — the
    company still hears about the transition via the generic "fields changed"
    mail, which is accurate.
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

    with (
        patch(_PATCH_NOTIFY_EMAIL, new_callable=AsyncMock) as mock_email,
        patch(_PATCH_EMAIL, new_callable=AsyncMock),
    ):
        await update_job(job.id, JobAdminUpdate(status=JobStatus.CLOSED), session)
        await session.commit()

    subjects = [c.kwargs["subject"] for c in mock_email.call_args_list]
    assert not any("נסגרה" in s for s in subjects)  # no closure announcement
    assert any("עודכן" in s for s in subjects)  # generic update mail still sent

    # The sweep itself is unconditional — only the announcement is gated.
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
        patch(_PATCH_NOTIFY_EMAIL, new_callable=AsyncMock),
        patch(_PATCH_EMAIL, new_callable=AsyncMock),
        patch(_PATCH_EMBED),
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
        patch(_PATCH_NOTIFY_EMAIL, new_callable=AsyncMock),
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
        patch(_PATCH_NOTIFY_EMAIL, new_callable=AsyncMock),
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
        patch(_PATCH_NOTIFY_EMAIL, new_callable=AsyncMock),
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
        patch(_PATCH_NOTIFY_EMAIL, new_callable=AsyncMock),
        patch(_PATCH_EMAIL, new_callable=AsyncMock),
    ):
        await update_job(job_id, JobAdminUpdate(status=JobStatus.CLOSED), session)
        await session.commit()

    job = await session.get(Job, job_id)
    assert job is not None
    closed_at = job.closed_at
    updated_at = job.updated_at

    with patch(_PATCH_NOTIFY_EMAIL, new_callable=AsyncMock):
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
        patch(_PATCH_NOTIFY_EMAIL, new_callable=AsyncMock),
        patch(_PATCH_EMAIL, new_callable=AsyncMock),
        patch(_PATCH_EMBED),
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
        patch(_PATCH_NOTIFY_EMAIL, new_callable=AsyncMock),
        patch(_PATCH_EMAIL, new_callable=AsyncMock),
    ):
        await update_job(job_id, JobAdminUpdate(status=JobStatus.CLOSED), session)
        await session.commit()

    await session.refresh(contact)
    await session.refresh(review)
    assert contact.status == ApplicationStatus.JOB_CLOSED
    assert review.status == ApplicationStatus.JOB_CLOSED
