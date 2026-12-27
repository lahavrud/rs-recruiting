"""Admin service functions for application (match) management."""

from typing import Any, Literal

from sqlalchemy import case, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from rs_shared.core.infrastructure.database_helpers import get_by_id_or_raise
from rs_shared.core.infrastructure.pagination import (
    CursorPage,
    SortValue,
    apply_cursor,
    build_cursor_page,
    clamp_limit,
)
from rs_shared.core.services.email_suppression import (
    normalize_email,
    suppressed_reasons,
)
from rs_shared.enums import ApplicationStatus
from rs_shared.models import Application, CandidateProfile, Job
from rs_shared.schemas import ApplicationWithDetails, AuditLogRead
from rs_shared.services.admin._application_status import (
    update_application_status as update_application_status,
)
from rs_shared.services.admin._filters import (
    LIKE_ESCAPE,
    candidate_matches_search,
    candidate_not_deleted,
    contains_pattern,
)
from rs_shared.services.exceptions import ApplicationNotFoundError
from rs_shared.services.utils.application_audit import audit_application_deletes
from rs_shared.services.utils.audit import list_audit_events

ApplicationSortColumn = Literal["name", "created_at", "status"]

# Status display ordering — derived from the pipeline order on the enum
# (ApplicationStatus.sort_weight) so it can never drift from the value set.
_STATUS_PRIORITY: dict[ApplicationStatus, int] = {
    s: s.sort_weight for s in ApplicationStatus
}


def _sort_column(column: ApplicationSortColumn) -> Any:
    if column == "name":
        return CandidateProfile.full_name
    if column == "status":
        return case(
            *[(Application.status == k, v) for k, v in _STATUS_PRIORITY.items()],
            else_=len(_STATUS_PRIORITY),
        )
    return Application.created_at


async def _flag_suppressed(
    session: AsyncSession, items: list[ApplicationWithDetails]
) -> None:
    """Set ``candidate_email_suppressed`` on each item, in one query for the page."""
    suppressed = await suppressed_reasons(session, (a.candidate.email for a in items))
    for item in items:
        item.candidate_email_suppressed = (
            normalize_email(item.candidate.email) in suppressed
        )


def _sort_value(application: Application, column: ApplicationSortColumn) -> SortValue:
    if column == "name":
        return application.candidate.full_name
    if column == "status":
        return _STATUS_PRIORITY.get(application.status, len(_STATUS_PRIORITY))
    return application.created_at


async def list_applications(
    session: AsyncSession,
    *,
    status: ApplicationStatus | None = None,
    job_id: int | None = None,
    candidate_id: int | None = None,
    q: str | None = None,
    cursor: str | None = None,
    limit: int | None = None,
    sort: ApplicationSortColumn = "created_at",
    order: Literal["asc", "desc"] = "desc",
    sort2: ApplicationSortColumn | None = None,
    order2: Literal["asc", "desc"] = "desc",
    include_deleted: bool = False,
) -> CursorPage[ApplicationWithDetails]:
    """`sort="name"` sorts by the applying candidate's full name.

    `sort="status"` groups by status — needs-attention first when
    `order="asc"`, last when `order="desc"`.

    `sort2` adds a second, independent sort column as a tiebreaker — e.g.
    `sort="status"` with `sort2="created_at"` groups by status, then orders
    by date within each group. A column can't be paired with itself.

    `q`, when given, case-insensitively substring-matches candidate
    name/email/phone and job title.

    `include_deleted`, when False (default), hides applications whose
    candidate has been tombstoned. The applications themselves survive the
    deletion by design — this filters the view, never the data.
    """
    if sort2 == sort:
        sort2 = None
    page_size = clamp_limit(limit)
    base = select(Application).options(
        selectinload(Application.job).selectinload(Job.company),  # pyright: ignore[reportArgumentType]
        selectinload(Application.candidate),  # pyright: ignore[reportArgumentType]
    )
    if status is not None:
        base = base.where(Application.status == status)  # pyright: ignore[reportArgumentType]
    if job_id is not None:
        base = base.where(Application.job_id == job_id)  # pyright: ignore[reportArgumentType]
    if candidate_id is not None:
        base = base.where(Application.candidate_id == candidate_id)  # pyright: ignore[reportArgumentType]

    needs_candidate_join = (
        (sort == "name" or sort2 == "name")
        or bool(q and q.strip())
        or not include_deleted
    )
    if needs_candidate_join:
        base = base.join(
            CandidateProfile,
            Application.candidate_id == CandidateProfile.id,  # pyright: ignore[reportArgumentType]
        )
    if not include_deleted:
        base = base.where(candidate_not_deleted())

    if q and q.strip():
        term = q.strip()
        base = base.join(Job, Application.job_id == Job.id).where(  # pyright: ignore[reportArgumentType]
            or_(
                candidate_matches_search(term),
                Job.title.ilike(contains_pattern(term), escape=LIKE_ESCAPE),  # pyright: ignore[reportArgumentType]
            )
        )

    sort_col = _sort_column(sort)
    secondary_col = _sort_column(sort2) if sort2 is not None else None
    sort_key = sort if sort2 is None else f"{sort},{sort2}"

    query = apply_cursor(
        base,
        sort_col=sort_col,  # pyright: ignore[reportArgumentType]
        id_col=Application.id,  # pyright: ignore[reportArgumentType]
        cursor=cursor,
        limit=page_size,
        sort_key=sort_key,
        direction=order,
        secondary_col=secondary_col,  # pyright: ignore[reportArgumentType]
        secondary_direction=order2,
    )
    rows = list((await session.execute(query)).scalars().all())

    def _cursor_key(
        a: Application,
    ) -> tuple[SortValue, int] | tuple[SortValue, SortValue | None, int]:
        if sort2 is not None:
            return _sort_value(a, sort), _sort_value(a, sort2), a.id
        return _sort_value(a, sort), a.id

    page = build_cursor_page(
        rows,
        serializer=ApplicationWithDetails.model_validate,
        cursor_key=_cursor_key,
        limit=page_size,
        sort_key=sort_key,
    )
    await _flag_suppressed(session, page.items)
    return page


async def get_application(
    application_id: int, session: AsyncSession
) -> ApplicationWithDetails:
    application = await get_by_id_or_raise(
        session,
        Application,
        application_id,
        lambda pk: ApplicationNotFoundError(f"Application with ID {pk} not found"),
        options=[
            selectinload(Application.job).selectinload(Job.company),  # pyright: ignore[reportArgumentType]
            selectinload(Application.candidate),  # pyright: ignore[reportArgumentType]
        ],
    )
    result = ApplicationWithDetails.model_validate(application)
    await _flag_suppressed(session, [result])
    return result


async def get_application_activity(
    application_id: int,
    session: AsyncSession,
    *,
    cursor: str | None = None,
    limit: int | None = None,
) -> CursorPage[AuditLogRead]:
    """Activity timeline for an application's record pane.

    Creation is the oldest event, so the last page holds its
    `application.create` row if one was written. Applications older than that
    action get a synthetic "submitted" / "pushed_by_admin" entry instead.

    Raises:
        ApplicationNotFoundError: If no application with that id exists.
    """
    application = await get_by_id_or_raise(
        session,
        Application,
        application_id,
        lambda pk: ApplicationNotFoundError(f"Application with ID {pk} not found"),
    )
    page = await list_audit_events(
        session,
        target_type="Application",
        target_id=application_id,
        cursor=cursor,
        limit=limit,
    )
    has_creation_row = any(e.action == "application.create" for e in page.items)
    if page.next_cursor is None and not has_creation_row:
        action = (
            "application.pushed_by_admin"
            if application.pushed_by_admin_id is not None
            else "application.submitted"
        )
        page.items.append(
            AuditLogRead(
                id=-application_id,
                actor_user_id=application.pushed_by_admin_id,
                action=action,
                target_type="Application",
                target_id=application_id,
                detail=None,
                ip_address=None,
                created_at=application.created_at,
            )
        )
    return page


async def delete_application(
    application_id: int,
    session: AsyncSession,
    *,
    actor_user_id: int | None = None,
    ip_address: str | None = None,
) -> None:
    """Removes only the job <-> candidate link; candidate profile and job are untouched.

    Raises:
        ApplicationNotFoundError: If application not found
    """
    application = await session.get(Application, application_id)
    if application is None:
        raise ApplicationNotFoundError(
            f"Application with ID {application_id} not found"
        )
    await audit_application_deletes(
        session,
        Application.id == application_id,  # pyright: ignore[reportArgumentType]
        actor_user_id=actor_user_id,
        ip_address=ip_address,
    )
    await session.delete(application)
    await session.flush()
