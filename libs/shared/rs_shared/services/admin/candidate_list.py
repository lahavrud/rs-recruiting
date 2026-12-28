"""The admin candidates page's list: people, narrowed by a search and filters.

One row per person with their applications (job and stage), whether a CV is on
file, the latest activity and, when the page search matched somewhere the row
doesn't show, why (``match``).

The page search ``q`` matches the name, email and phone exactly like the person
search (``candidate_matches_search``), plus the titles of the jobs the person
applied to and the CV's extracted text (``CandidateProfile.parsed_text``). A hit
in the name, email or phone needs no explanation, so ``match`` is only set for a
hit in the CV (preferred: it says something the row doesn't) or a job title.

Why no index (measured 2026-12-28 on Postgres 16, local: ``list_candidate_rows``
wall time, 4 KB of Hebrew/English CV text per person, 2 applications each):

- 1,000 people: 30 ms with no search, 35 ms for a CV hit, 70 ms for a search
  that matches nobody (it scans every CV text, title and phone). 20,000 people:
  50 ms, 170 ms, 1.1 s. 100,000 people: 200 ms, 1.3 s, 6 s.
- A ``pg_trgm`` GIN index on ``parsed_text`` would cut a search to a few ms at
  any of these sizes, but costs a ``CREATE EXTENSION`` in the migration chain
  and in ``init_db`` and index upkeep on every CV write. This is hundreds of
  candidates, so not now; revisit near 10,000. Without a search the CV text
  is never loaded.
"""

from datetime import datetime
from typing import Literal

from sqlalchemy import ColumnElement, Select, exists, false, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import load_only

from rs_shared.core.infrastructure.pagination import (
    CursorPage,
    SortValue,
    apply_cursor,
    build_cursor_page,
    clamp_limit,
)
from rs_shared.enums import ApplicationStatus
from rs_shared.models import (
    Application,
    ApplicationNote,
    AuditLog,
    CandidateProfile,
    Job,
)
from rs_shared.schemas import (
    CandidateListRow,
    CandidateSearchApplication,
)
from rs_shared.services.admin._candidate_list_match import match_for
from rs_shared.services.admin._filters import (
    LIKE_ESCAPE,
    candidate_matches_search,
    candidate_not_deleted,
    contains_pattern,
)

CandidateListSort = Literal["activity", "created_at", "name"]
# Each sort's natural direction: the latest first, names A to Z.
_NATURAL_ORDER: dict[str, Literal["asc", "desc"]] = {"name": "asc"}


def _last_activity() -> ColumnElement[datetime]:
    """The latest of the sign-up, application changes, notes and audited admin actions.

    ``GREATEST`` skips NULLs, so a person with no applications or audit rows is
    dated by their sign-up. The three aggregates are one row per person, joined
    by the caller.
    """
    return func.greatest(
        CandidateProfile.created_at,
        _APPLICATION_ACTIVITY.c.at,
        _NOTE_ACTIVITY.c.at,
        _AUDIT_ACTIVITY.c.at,
    )


_APPLICATION_ACTIVITY = (
    select(
        Application.candidate_id.label("candidate_id"),
        func.max(Application.updated_at).label("at"),
    )
    .group_by(Application.candidate_id)
    .subquery("application_activity")
)
_NOTE_ACTIVITY = (
    select(
        Application.candidate_id.label("candidate_id"),
        func.max(ApplicationNote.created_at).label("at"),
    )
    .join(ApplicationNote, ApplicationNote.application_id == Application.id)  # pyright: ignore[reportArgumentType]
    .group_by(Application.candidate_id)
    .subquery("note_activity")
)
_AUDIT_ACTIVITY = (
    select(
        AuditLog.target_id.label("candidate_id"),
        func.max(AuditLog.created_at).label("at"),
    )
    .where(AuditLog.target_type == "CandidateProfile")  # pyright: ignore[reportArgumentType]
    .group_by(AuditLog.target_id)
    .subquery("audit_activity")
)


def _has_application(*conditions: ColumnElement[bool]) -> ColumnElement[bool]:
    """EXISTS an application of the person (the outer profile) meeting all of them."""
    return (
        exists()
        .where(Application.candidate_id == CandidateProfile.id, *conditions)  # pyright: ignore[reportArgumentType]
        .correlate(CandidateProfile)
    )


def _search_condition(q: str) -> ColumnElement[bool]:
    """Name, email, phone, a job title applied to, or the CV text contains ``q``."""
    term = contains_pattern(q)
    return or_(
        candidate_matches_search(q),
        _has_application(
            Application.job_id == Job.id,  # pyright: ignore[reportArgumentType]
            Job.title.ilike(term, escape=LIKE_ESCAPE),  # pyright: ignore[reportArgumentType]
        ).correlate(CandidateProfile),
        CandidateProfile.parsed_text.ilike(term, escape=LIKE_ESCAPE),  # pyright: ignore[reportAttributeAccessIssue,reportOptionalMemberAccess]
    )


async def _applications_of(
    session: AsyncSession, candidate_ids: list[int]
) -> dict[int, list[CandidateSearchApplication]]:
    """Each person's applications with the job title, newest first."""
    by_candidate: dict[int, list[CandidateSearchApplication]] = {
        i: [] for i in candidate_ids
    }
    if not candidate_ids:
        return by_candidate
    rows = await session.execute(
        select(
            Application.id,
            Application.candidate_id,
            Application.job_id,
            Application.status,
            Job.title,
        )
        .join(Job, Application.job_id == Job.id)  # pyright: ignore[reportArgumentType]
        .where(Application.candidate_id.in_(candidate_ids))  # pyright: ignore[reportAttributeAccessIssue]
        .order_by(Application.created_at.desc(), Application.id.desc())  # pyright: ignore[reportAttributeAccessIssue]
    )
    for app_id, candidate_id, job_id, status, title in rows.all():
        by_candidate[candidate_id].append(
            CandidateSearchApplication(
                id=app_id, job_id=job_id, job_title=title, status=status
            )
        )
    return by_candidate


def _filtered(
    stmt: Select,
    *,
    q: str,
    stage: ApplicationStatus | None,
    job_id: int | None,
    has_cv: bool | None,
    no_applications: bool,
    include_deleted: bool,
) -> Select:
    if not include_deleted:
        stmt = stmt.where(candidate_not_deleted())
    if q:
        stmt = stmt.where(_search_condition(q))
    if stage is not None or job_id is not None:
        # One application with both: "in this stage, for this job", not two others.
        conditions: list[ColumnElement[bool]] = []
        if stage is not None:
            conditions.append(Application.status == stage)  # pyright: ignore[reportArgumentType]
        if job_id is not None:
            conditions.append(Application.job_id == job_id)  # pyright: ignore[reportArgumentType]
        stmt = stmt.where(_has_application(*conditions))
    if no_applications:
        stmt = stmt.where(~_has_application())
    if has_cv is True:
        stmt = stmt.where(CandidateProfile.resume_path.is_not(None))  # pyright: ignore[reportAttributeAccessIssue,reportOptionalMemberAccess]
    elif has_cv is False:
        stmt = stmt.where(CandidateProfile.resume_path.is_(None))  # pyright: ignore[reportAttributeAccessIssue,reportOptionalMemberAccess]
    return stmt


async def list_candidate_rows(
    session: AsyncSession,
    *,
    cursor: str | None = None,
    limit: int | None = None,
    q: str | None = None,
    stage: ApplicationStatus | None = None,
    job_id: int | None = None,
    has_cv: bool | None = None,
    no_applications: bool = False,
    include_deleted: bool = False,
    sort: CandidateListSort = "activity",
    order: Literal["asc", "desc"] | None = None,
) -> CursorPage[CandidateListRow]:
    """One keyset page of people for the candidates page.

    ``sort``: ``activity`` (latest application change or admin action, the
    default), ``created_at`` (newest sign-up) or ``name``. ``order`` defaults to
    each sort's natural direction. Every sort ends on the id, so pages never
    repeat or skip a person. ``stage`` and ``job_id`` together mean one
    application in that stage for that job. Deleted (tombstoned) people appear
    only with ``include_deleted``; their name and contact are scrubbed, their
    applications are kept.

    Raises:
        InvalidCursorError: If ``cursor`` is malformed or came from another sort.
    """
    page_size = clamp_limit(limit)
    q = (q or "").strip()
    direction = order or _NATURAL_ORDER.get(sort, "desc")
    last_activity = _last_activity()
    identity_hit = candidate_matches_search(q) if q else None

    columns = [
        CandidateProfile.id,
        CandidateProfile.full_name,
        CandidateProfile.email,
        CandidateProfile.phone,
        CandidateProfile.resume_path,
        CandidateProfile.created_at,
        CandidateProfile.deleted_at,
    ]
    if q:
        # The CV text is read only to cut a snippet from it.
        columns.append(CandidateProfile.parsed_text)  # pyright: ignore[reportArgumentType]
    stmt = (
        select(
            CandidateProfile,
            last_activity.label("last_activity"),
            (identity_hit if identity_hit is not None else false()).label(
                "identity_hit"
            ),
        )
        .options(load_only(*columns))  # pyright: ignore[reportArgumentType]
        .outerjoin(
            _APPLICATION_ACTIVITY,
            _APPLICATION_ACTIVITY.c.candidate_id == CandidateProfile.id,  # pyright: ignore[reportArgumentType]
        )
        .outerjoin(
            _NOTE_ACTIVITY,
            _NOTE_ACTIVITY.c.candidate_id == CandidateProfile.id,  # pyright: ignore[reportArgumentType]
        )
        .outerjoin(
            _AUDIT_ACTIVITY,
            _AUDIT_ACTIVITY.c.candidate_id == CandidateProfile.id,  # pyright: ignore[reportArgumentType]
        )
    )
    stmt = _filtered(
        stmt,
        q=q,
        stage=stage,
        job_id=job_id,
        has_cv=has_cv,
        no_applications=no_applications,
        include_deleted=include_deleted,
    )
    sort_col = {
        "activity": last_activity,
        "created_at": CandidateProfile.created_at,
        "name": CandidateProfile.full_name,
    }[sort]
    stmt = apply_cursor(
        stmt,
        sort_col=sort_col,  # pyright: ignore[reportArgumentType]
        id_col=CandidateProfile.id,  # pyright: ignore[reportArgumentType]
        cursor=cursor,
        limit=page_size,
        sort_key=sort,
        direction=direction,
    )
    rows = list((await session.execute(stmt)).all())
    applications = await _applications_of(
        session, [profile.id for profile, _, _ in rows if profile.id is not None]
    )

    def serialize(row: tuple[CandidateProfile, datetime, bool]) -> CandidateListRow:
        profile, activity, is_identity_hit = row
        apps = applications[profile.id]  # pyright: ignore[reportArgumentType]
        return CandidateListRow(
            id=profile.id,  # pyright: ignore[reportArgumentType]
            full_name=profile.full_name,
            email=profile.email,
            phone=profile.phone,
            has_cv=profile.resume_path is not None,
            is_deleted=profile.deleted_at is not None,
            created_at=profile.created_at,
            last_activity=activity,
            applications=apps,
            match=match_for(
                q,
                identity_hit=bool(is_identity_hit),
                parsed_text=profile.parsed_text if q else None,
                applications=apps,
            )
            if q
            else None,
        )

    def cursor_key(
        row: tuple[CandidateProfile, datetime, bool],
    ) -> tuple[SortValue, int]:
        profile, activity, _ = row
        value = {
            "activity": activity,
            "created_at": profile.created_at,
            "name": profile.full_name,
        }[sort]
        return value, profile.id  # pyright: ignore[reportReturnType]

    return build_cursor_page(
        rows,
        serializer=serialize,
        cursor_key=cursor_key,
        limit=page_size,
        sort_key=sort,
    )
