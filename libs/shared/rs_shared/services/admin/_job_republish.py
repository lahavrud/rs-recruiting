"""Whether a closed job may be republished: was it on the site when it closed?

Split out of ``jobs.py`` for the 300-line cap; exercised through
``get_admin_job`` and ``update_job`` in tests/services/admin/test_jobs.py.
"""

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from rs_shared.enums import JobStatus
from rs_shared.models import Application, AuditLog

_STATUS_MOVE_PREFIX = "status="


def status_move_detail(old: JobStatus, new: JobStatus) -> str:
    """The status transition a ``job.update`` records next to its field names.

    Status values are not personal data, so unlike the other fields the values
    are kept: ``can_republish`` reads them to tell a job closed while it was on
    the site from one closed while it waited for approval.
    """
    return f"{_STATUS_MOVE_PREFIX}{old.value}->{new.value}"


async def was_live_when_closed(job_id: int, session: AsyncSession) -> bool:
    """Whether a closed job was on the site (PUBLISHED) when it closed.

    Nothing on the row says so (``published_at`` is cleared on the way out), so
    it is read from the job's audit trail, oldest first:

    - live: an admin create as PUBLISHED, an approval, an edit to PUBLISHED;
    - not live: a company create, an admin create in another status, a
      rejection at approval, an edit back to PENDING_APPROVAL;
    - an edit to CLOSED changes nothing; an older ``job.update`` that changed
      the status without recording the values leaves it unknown.

    Unknown at the end (jobs older than the audit trail, or such an edit): a
    candidate's own application (not an admin push) proves the job was on the
    site, since candidates can only apply to a published job. Otherwise False:
    a missing "republish" is harmless (the edit form can still publish), a
    wrong one would publish a company's job without its approval email.
    """
    rows = (
        await session.execute(
            select(AuditLog.action, AuditLog.detail)
            .where(
                AuditLog.target_type == "job",  # pyright: ignore[reportArgumentType]
                AuditLog.target_id == job_id,  # pyright: ignore[reportArgumentType]
                AuditLog.action.in_(  # pyright: ignore[reportAttributeAccessIssue]
                    ("job.create", "job.update", "job_approved", "job_rejected")
                ),
            )
            .order_by(AuditLog.created_at, AuditLog.id)  # pyright: ignore[reportArgumentType]
        )
    ).all()
    live: bool | None = None
    for action, detail in rows:
        text = detail or ""
        if action == "job_approved":
            live = True
        elif action == "job_rejected":
            live = False
        elif action == "job.create":
            live = "status=PUBLISHED" in text
        else:  # job.update: "fields=a,status;status=OLD->NEW"
            fields, _, move = text.partition(";")
            if move.startswith(_STATUS_MOVE_PREFIX):
                target = move.rsplit("->", 1)[-1]
                if target == JobStatus.PUBLISHED.value:
                    live = True
                elif target == JobStatus.PENDING_APPROVAL.value:
                    live = False
            elif "status" in fields.removeprefix("fields=").split(","):
                live = None
    if live is not None:
        return live
    applied = await session.execute(
        select(Application.id)
        .where(
            Application.job_id == job_id,  # pyright: ignore[reportArgumentType]
            Application.pushed_by_admin_id.is_(None),  # pyright: ignore[reportAttributeAccessIssue,reportOptionalMemberAccess]
        )
        .limit(1)
    )
    return applied.first() is not None
