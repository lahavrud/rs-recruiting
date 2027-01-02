"""RS's decline email: the one renderer, the preview, and the one send path."""

from collections.abc import Awaitable, Callable
from unittest.mock import AsyncMock, patch

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from rs_shared.core.infrastructure.transactions import transactional
from rs_shared.core.tasks import queue_email as real_queue_email
from rs_shared.enums import ApplicationStatus, EmailSuppressionReason, JobStatus
from rs_shared.models import (
    Application,
    CompanyProfile,
    EmailOutbox,
    EmailSuppression,
    Job,
)
from rs_shared.services.admin.applications import update_application_status
from rs_shared.services.admin.decline_email import (
    build_decline_email,
    preview_decline_email,
)
from rs_shared.services.exceptions import ApplicationNotFoundError

_QUEUE = "rs_shared.services.admin.decline_email.queue_email"

MakeApp = Callable[..., Awaitable[Application]]


async def _declinable(
    session: AsyncSession,
    company: CompanyProfile,
    make_job: Callable[..., Job],
    make_application: MakeApp,
    email: str = "dana@test.com",
) -> Application:
    assert company.id is not None
    job = make_job(company.id, JobStatus.PUBLISHED, title="מנהלת חשבונות")
    session.add(job)
    await session.flush()
    assert job.id is not None
    app = await make_application(session, job.id, email)
    await session.commit()
    return app


async def _stamp(session_local_factory, app_id: int):
    """``decline_emailed_at`` as committed, read through a separate session."""
    async with session_local_factory() as fresh:
        return await fresh.scalar(
            select(Application.decline_emailed_at).where(Application.id == app_id)
        )


def test_build_decline_email_names_the_job_and_escapes_the_name():
    email = build_decline_email(
        to="x@test.com",
        candidate_name="<b>דנה</b>",
        job_title="מנהלת חשבונות",
        candidate_profile_id=7,
    )

    assert email["to"] == "x@test.com"
    assert "מנהלת חשבונות" in email["subject"]
    assert "&lt;b&gt;דנה&lt;/b&gt;" in email["html_body"]
    assert "<b>דנה</b>" not in email["html_body"]
    assert email["body"].splitlines()[2] == "<b>דנה</b> שלום,"


@pytest.mark.asyncio
async def test_preview_renders_the_email_the_decline_sends(
    session: AsyncSession,
    company_with_user: CompanyProfile,
    make_job,
    make_application,
):
    app = await _declinable(session, company_with_user, make_job, make_application)

    preview = await preview_decline_email(app.id, session)
    with patch(_QUEUE, new_callable=AsyncMock) as queued:
        _, sent = await update_application_status(
            app.id, ApplicationStatus.REJECTED_BY_ADMIN, session
        )

    assert preview.decline_emailed_at is None
    assert sent == [queued.await_args.kwargs]
    assert (preview.to, preview.subject, preview.html_body) == (
        sent[0]["to"],
        sent[0]["subject"],
        sent[0]["html_body"],
    )


@pytest.mark.asyncio
async def test_preview_sends_nothing_and_says_when_one_was_sent(
    session: AsyncSession,
    company_with_user: CompanyProfile,
    make_job,
    make_application,
):
    app = await _declinable(session, company_with_user, make_job, make_application)
    await update_application_status(
        app.id, ApplicationStatus.REJECTED_BY_ADMIN, session
    )
    await session.commit()

    with patch(_QUEUE, new_callable=AsyncMock) as queued:
        preview = await preview_decline_email(app.id, session)

    queued.assert_not_awaited()
    assert preview.decline_emailed_at is not None


@pytest.mark.asyncio
async def test_preview_unknown_application(session: AsyncSession):
    with pytest.raises(ApplicationNotFoundError):
        await preview_decline_email(99999, session)


@pytest.mark.asyncio
async def test_decline_commits_the_outbox_row_and_the_stamp_together(
    session: AsyncSession,
    company_with_user: CompanyProfile,
    make_job,
    make_application,
    session_local_factory,
):
    """The real outbox write, checked from a separate session: the email and
    ``decline_emailed_at`` commit with the decline."""
    app = await _declinable(session, company_with_user, make_job, make_application)

    with (
        patch(_QUEUE, real_queue_email),
        patch(
            "rs_shared.core.tasks.enqueue_send_outbox_email_task",
            new_callable=AsyncMock,
        ),
    ):
        async with transactional(session):
            await update_application_status(
                app.id, ApplicationStatus.REJECTED_BY_ADMIN, session
            )

    async with session_local_factory() as fresh:
        rows = list((await fresh.execute(select(EmailOutbox))).scalars().all())
    assert [row.to_addrs for row in rows] == [["dana@test.com"]]
    assert await _stamp(session_local_factory, app.id) is not None


@pytest.mark.asyncio
async def test_a_suppressed_address_gets_no_email_and_no_stamp(
    session: AsyncSession,
    company_with_user: CompanyProfile,
    make_job,
    make_application,
    session_local_factory,
):
    """SES suppressed the address (a bounce): the outbox records the skipped
    send, and the application does not claim the candidate got a decline."""
    app = await _declinable(session, company_with_user, make_job, make_application)
    session.add(
        EmailSuppression(email="dana@test.com", reason=EmailSuppressionReason.BOUNCE)
    )
    await session.commit()

    with (
        patch(_QUEUE, real_queue_email),
        patch(
            "rs_shared.core.tasks.enqueue_send_outbox_email_task",
            new_callable=AsyncMock,
        ),
    ):
        async with transactional(session):
            await update_application_status(
                app.id, ApplicationStatus.REJECTED_BY_ADMIN, session
            )

    assert await _stamp(session_local_factory, app.id) is None


@pytest.mark.asyncio
async def test_a_rolled_back_decline_leaves_no_email_and_no_stamp(
    session: AsyncSession,
    company_with_user: CompanyProfile,
    make_job,
    make_application,
    session_local_factory,
):
    app = await _declinable(session, company_with_user, make_job, make_application)
    app_id = app.id  # the rollback expires the instance

    with (
        patch(_QUEUE, real_queue_email),
        patch(
            "rs_shared.core.tasks.enqueue_send_outbox_email_task",
            new_callable=AsyncMock,
        ),
        pytest.raises(RuntimeError),
    ):
        async with transactional(session):
            await update_application_status(
                app_id, ApplicationStatus.REJECTED_BY_ADMIN, session
            )
            raise RuntimeError("the request failed after the decline")

    async with session_local_factory() as fresh:
        assert (await fresh.execute(select(EmailOutbox))).first() is None
    assert await _stamp(session_local_factory, app_id) is None


@pytest.mark.asyncio
async def test_a_decline_without_email_leaves_no_stamp(
    session: AsyncSession,
    company_with_user: CompanyProfile,
    make_job,
    make_application,
):
    app = await _declinable(session, company_with_user, make_job, make_application)

    with patch(_QUEUE, new_callable=AsyncMock) as queued:
        result, sent = await update_application_status(
            app.id,
            ApplicationStatus.REJECTED_BY_ADMIN,
            session,
            expected_status=ApplicationStatus.PENDING_ADMIN_REVIEW,
            notify_candidate=False,
        )

    queued.assert_not_awaited()
    assert sent == []
    assert result.decline_emailed_at is None


@pytest.mark.asyncio
async def test_a_reopen_keeps_the_stamp_and_a_second_decline_renews_it(
    session: AsyncSession,
    company_with_user: CompanyProfile,
    make_job,
    make_application,
):
    app = await _declinable(session, company_with_user, make_job, make_application)

    first, _ = await update_application_status(
        app.id, ApplicationStatus.REJECTED_BY_ADMIN, session
    )
    reopened, _ = await update_application_status(
        app.id,
        ApplicationStatus.PENDING_ADMIN_REVIEW,
        session,
        expected_status=ApplicationStatus.REJECTED_BY_ADMIN,
    )
    # The admin left "no email" on: the stamp still says when the first went out.
    skipped, _ = await update_application_status(
        app.id,
        ApplicationStatus.REJECTED_BY_ADMIN,
        session,
        expected_status=ApplicationStatus.PENDING_ADMIN_REVIEW,
        notify_candidate=False,
    )
    await update_application_status(
        app.id,
        ApplicationStatus.PENDING_ADMIN_REVIEW,
        session,
        expected_status=ApplicationStatus.REJECTED_BY_ADMIN,
    )
    sent_again, _ = await update_application_status(
        app.id,
        ApplicationStatus.REJECTED_BY_ADMIN,
        session,
        expected_status=ApplicationStatus.PENDING_ADMIN_REVIEW,
    )

    assert first.decline_emailed_at is not None
    assert reopened.decline_emailed_at == first.decline_emailed_at
    assert skipped.decline_emailed_at == first.decline_emailed_at
    assert sent_again.decline_emailed_at is not None
    assert sent_again.decline_emailed_at > first.decline_emailed_at
