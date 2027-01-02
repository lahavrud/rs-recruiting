"""Application status-update logic for admin service.

Split out of applications.py to satisfy the 300-line file cap.
Exercised end-to-end via tests/services/admin/test_applications.py.
"""

from datetime import datetime, timezone
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from rs_shared.core.infrastructure.database_helpers import get_by_id_or_raise
from rs_shared.enums import ApplicationStatus
from rs_shared.models import Application
from rs_shared.schemas import ApplicationRead
from rs_shared.services.admin.application_notes import sync_legacy_note
from rs_shared.services.admin.decline_email import queue_decline_email
from rs_shared.services.exceptions import (
    ApplicationNotEditableError,
    ApplicationNotFoundError,
    ApplicationStatusConflictError,
)
from rs_shared.services.utils.audit import record_audit_event


async def update_application_status(
    application_id: int,
    new_status: ApplicationStatus,
    session: AsyncSession,
    admin_notes: str | None = None,
    *,
    expected_status: ApplicationStatus | None = None,
    notify_candidate: bool = True,
    actor_user_id: int | None = None,
    ip_address: str | None = None,
) -> tuple[ApplicationRead, list[dict[str, Any]]]:
    """Update an application's status and optionally add admin notes.

    Enforces valid status transitions. A fresh move to REJECTED_BY_ADMIN
    queues RS's decline email through ``queue_decline_email`` (the outbox, in
    the caller's transaction), so call this inside ``transactional()``: the
    email and its ``decline_emailed_at`` stamp commit with the change or not
    at all.

    Args:
        application_id: ID of the application to update
        new_status: The target status
        session: Database session
        admin_notes: Optional notes from the admin
        expected_status: If given, the update applies only while the
            application is still in this status
        notify_candidate: False sends the candidate nothing: the admin chose
            "no email" in the decline step, or the move takes an earlier one
            back (an undo). Honoured only together with ``expected_status``
            (the job page sends it with both). The endpoint is admin-only, and
            every skipped email is audited as "(no email)". A candidate who
            opted out of status emails is never emailed, whatever this says.

    Returns:
        Tuple of (updated ApplicationRead, the emails queued). Each email dict
        has keys: ``to``, ``subject``, ``body``, ``html_body``.

    Raises:
        ApplicationNotFoundError: If application not found
        ApplicationStatusConflictError: If ``expected_status`` no longer matches
    """
    application = await get_by_id_or_raise(
        session,
        Application,
        application_id,
        lambda pk: ApplicationNotFoundError(f"Application with ID {pk} not found"),
        options=[
            selectinload(Application.candidate),  # pyright: ignore[reportArgumentType]
            selectinload(Application.job),  # pyright: ignore[reportArgumentType]
        ],
    )

    old_status = application.status

    if old_status == ApplicationStatus.WITHDRAWN:
        raise ApplicationNotEditableError(
            "Cannot change status of a withdrawn application"
        )

    if expected_status is not None and old_status != expected_status:
        raise ApplicationStatusConflictError(
            f"Application is {old_status.value}, expected {expected_status.value}"
        )

    application.status = new_status
    if admin_notes is not None:
        application.admin_notes = admin_notes
        await sync_legacy_note(session, application, admin_notes, actor_user_id)
    application.updated_at = datetime.now(timezone.utc)
    await session.flush()

    # The screen-out rejection email is for RS-side rejections only
    # (REJECTED_BY_ADMIN) — an employer's own decline (REJECTED_BY_COMPANY)
    # is a separate, company-owned notification. The actor is now explicit in
    # the status, so we no longer infer it from ``pushed_by_admin_id``.
    rejection_due = (
        new_status == ApplicationStatus.REJECTED_BY_ADMIN
        and old_status != ApplicationStatus.REJECTED_BY_ADMIN
    )
    # A candidate who opted out of status emails gets no decline email,
    # whatever the caller asked: the outbox would drop it anyway, and this way
    # the audit row says "(no email)" like any other skipped one.
    opted_out = application.candidate.status_emails_off_at is not None
    notify = (notify_candidate or expected_status is None) and not opted_out
    newly_rejected_by_admin = rejection_due and notify

    if old_status != new_status:
        skipped = " (no email)" if rejection_due and not notify else ""
        await record_audit_event(
            session,
            actor_user_id=actor_user_id,
            action="application.status_change",
            target_type="Application",
            target_id=application_id,
            detail=f"{old_status.value}->{new_status.value}{skipped}",
            ip_address=ip_address,
        )

    email_payloads: list[dict[str, Any]] = []
    if newly_rejected_by_admin:
        email_payloads.append(await queue_decline_email(session, application))
        await session.flush()

    return ApplicationRead.model_validate(application), email_payloads
