"""Admin endpoints for candidate management."""

from typing import Literal

from fastapi import APIRouter, Depends, Query, Request, status
from sqlalchemy.ext.asyncio import AsyncSession

from rs_api.infrastructure.dependencies import client_ip, get_current_admin
from rs_api.infrastructure.error_handling import service_exception_to_http
from rs_shared.core.infrastructure.database import get_session
from rs_shared.core.infrastructure.pagination import (
    DEFAULT_LIMIT,
    MAX_LIMIT,
    CursorPage,
)
from rs_shared.core.infrastructure.transactions import transactional
from rs_shared.core.services.storage import get_storage_provider
from rs_shared.enums import ApplicationStatus
from rs_shared.models import User
from rs_shared.schemas import (
    CandidateActivityEvent,
    CandidateAdminDetail,
    CandidateAdminRead,
    CandidateListRow,
    CandidateSearchHit,
)
from rs_shared.services.admin.candidate_list import (
    CandidateListSort,
    list_candidate_rows,
)
from rs_shared.services.admin.candidate_search import search_candidates
from rs_shared.services.admin.candidates import (
    admin_tombstone_candidate,
    get_candidate,
    list_candidate_activity,
    list_candidates,
)
from rs_shared.services.exceptions import (
    CandidateAlreadyDeletedError,
    CandidateNotFoundError,
    InvalidCursorError,
)

router = APIRouter(prefix="/api/admin", tags=["admin"])


@router.get("/candidates", response_model=CursorPage[CandidateAdminRead])
async def get_candidates(
    cursor: str | None = None,
    limit: int = Query(default=DEFAULT_LIMIT, ge=1, le=MAX_LIMIT),
    q: str | None = Query(default=None, max_length=255),
    sort: Literal["name", "created_at"] = Query(default="created_at"),
    order: Literal["asc", "desc"] = Query(default="desc"),
    has_account: bool | None = Query(default=None),
    include_deleted: bool = Query(default=False),
    current_admin: User = Depends(get_current_admin),
    session: AsyncSession = Depends(get_session),
) -> CursorPage[CandidateAdminRead]:
    """List candidate profiles, sorted by `sort`/`order`, cursor-paginated.

    `q` filters by name/email (case-insensitive substring) or phone (digits
    only, +972 equal to a leading 0, at least 4 digits).
    `has_account` filters by account presence (`user_id NOT NULL`).
    `include_deleted` (default false) controls whether tombstoned rows appear.
    """
    try:
        return await list_candidates(
            session,
            cursor=cursor,
            limit=limit,
            q=q,
            sort=sort,
            order=order,
            has_account=has_account,
            include_deleted=include_deleted,
        )
    except InvalidCursorError as exc:
        raise service_exception_to_http(exc) from exc


# Declared before /candidates/{candidate_id}, which would otherwise take "list".
@router.get("/candidates/list", response_model=CursorPage[CandidateListRow])
async def list_candidate_rows_endpoint(
    cursor: str | None = None,
    limit: int = Query(default=DEFAULT_LIMIT, ge=1, le=MAX_LIMIT),
    q: str | None = Query(default=None, max_length=100),
    stage: ApplicationStatus | None = None,
    job_id: int | None = None,
    has_cv: bool | None = None,
    no_applications: bool = False,
    include_deleted: bool = False,
    sort: CandidateListSort = "activity",
    order: Literal["asc", "desc"] | None = None,
    current_admin: User = Depends(get_current_admin),
    session: AsyncSession = Depends(get_session),
) -> CursorPage[CandidateListRow]:
    """The candidates page: people with their applications, narrowed and sorted.

    `q` matches name/email (case-insensitive substring), phone (digits only,
    +972 equal to a leading 0, at least 4 digits), the titles of the jobs the
    person applied to and the CV's text; a row that matched only in the CV or a
    job title carries `match` with one trimmed line around the first hit.
    `stage` and `job_id` keep people with an application in that stage / for
    that job (both: one application with both). `has_cv` filters by a CV on file,
    `no_applications` keeps people with none. `sort` is `activity` (default,
    newest first), `created_at` or `name` (A to Z); `order` overrides the
    direction. Deleted people appear only with `include_deleted`.
    """
    try:
        return await list_candidate_rows(
            session,
            cursor=cursor,
            limit=limit,
            q=q,
            stage=stage,
            job_id=job_id,
            has_cv=has_cv,
            no_applications=no_applications,
            include_deleted=include_deleted,
            sort=sort,
            order=order,
        )
    except InvalidCursorError as exc:
        raise service_exception_to_http(exc) from exc


# Declared before /candidates/{candidate_id}, which would otherwise take "search".
@router.get("/candidates/search", response_model=list[CandidateSearchHit])
async def search_candidates_endpoint(
    q: str = Query(min_length=2, max_length=100),
    current_admin: User = Depends(get_current_admin),
    session: AsyncSession = Depends(get_session),
) -> list[CandidateSearchHit]:
    """Find people by name or phone for the admin's search, with their applications.

    The same match as `GET /candidates?q=`: name/email as a case-insensitive
    substring, the phone on digits only (+972 equal to a leading 0, at least 4
    digits). At most 10 people, by name; deleted candidates are never returned.
    """
    return await search_candidates(session, q)


@router.get("/candidates/{candidate_id}", response_model=CandidateAdminDetail)
async def get_candidate_endpoint(
    candidate_id: int,
    current_admin: User = Depends(get_current_admin),
    session: AsyncSession = Depends(get_session),
) -> CandidateAdminDetail:
    """Fetch a single candidate profile by id, with their last activity.

    `last_activity` is dated as on the candidates list: the sign-up, changes to
    their applications, notes and their own audited actions, never an admin
    viewing the record.
    """
    try:
        return await get_candidate(candidate_id, session)
    except CandidateNotFoundError as e:
        raise service_exception_to_http(e) from e


@router.get(
    "/candidates/{candidate_id}/activity",
    response_model=CursorPage[CandidateActivityEvent],
)
async def get_candidate_activity(
    candidate_id: int,
    cursor: str | None = None,
    limit: int = Query(default=DEFAULT_LIMIT, ge=1, le=MAX_LIMIT),
    current_admin: User = Depends(get_current_admin),
    session: AsyncSession = Depends(get_session),
) -> CursorPage[CandidateActivityEvent]:
    """Activity timeline: audit rows for the candidate and their applications."""
    try:
        return await list_candidate_activity(
            candidate_id, session, cursor=cursor, limit=limit
        )
    except (CandidateNotFoundError, InvalidCursorError) as exc:
        raise service_exception_to_http(exc) from exc


@router.delete("/candidates/{candidate_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_candidate_endpoint(
    candidate_id: int,
    request: Request,
    current_admin: User = Depends(get_current_admin),
    session: AsyncSession = Depends(get_session),
) -> None:
    """Tombstone a candidate: scrub PII, delete linked User, preserve applications.

    Returns 409 if the candidate is already tombstoned.
    """
    storage = get_storage_provider()
    try:
        async with transactional(session):
            await admin_tombstone_candidate(
                candidate_id,
                session,
                storage=storage,
                actor_user_id=current_admin.id,
                ip_address=client_ip(request),
            )
    except (CandidateNotFoundError, CandidateAlreadyDeletedError) as e:
        raise service_exception_to_http(e) from e
