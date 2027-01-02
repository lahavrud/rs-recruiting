"""Admin service layer for company management."""

import logging
from typing import Literal

from sqlalchemy import case, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from rs_shared.core.infrastructure.pagination import (
    CursorPage,
    apply_cursor,
    build_cursor_page,
    clamp_limit,
)
from rs_shared.core.infrastructure.storage_helpers import delete_file_best_effort
from rs_shared.core.infrastructure.transactions import defer_after_commit
from rs_shared.core.services.storage import get_storage_provider
from rs_shared.core.tasks import queue_email
from rs_shared.enums import UserRole
from rs_shared.models import (
    ActivationToken,
    Application,
    CompanyProfile,
    Job,
    User,
)
from rs_shared.schemas import (
    ActiveCompanyRead,
    CompanyProfileRead,
    PendingCompanyRead,
    UserRead,
)
from rs_shared.services.admin._filters import company_awaiting_approval
from rs_shared.services.admin._helpers import validate_company_user_pending
from rs_shared.services.admin.company_approval import approve_company  # re-exported
from rs_shared.services.admin.retained_documents import (
    ContractRetention,
    company_was_approved,
    plan_contract_retention,
    retain_contract_documents,
)
from rs_shared.services.exceptions import CompanyNotFoundError
from rs_shared.services.utils.application_audit import audit_application_deletes
from rs_shared.services.utils.audit import record_audit_event
from rs_shared.templates.email import build_rejection_email

__all__ = [
    "approve_company",
    "count_companies_awaiting_approval",
    "delete_active_company",
    "list_active_companies",
    "list_pending_companies",
    "reject_company",
]

_logger = logging.getLogger(__name__)

# Each company's latest unused activation link, at most one row per user, so the
# pending list's outer join can never repeat a company.
_LINK = (
    select(
        ActivationToken.user_id,
        func.max(ActivationToken.expires_at).label("expires_at"),
    )
    .where(ActivationToken.used == False)  # noqa: E712
    .group_by(ActivationToken.user_id)  # pyright: ignore[reportArgumentType]
    .subquery()
)
# The pending list's first sort key: 0 awaiting the admin (never approved, or
# its link expired), 1 approved with a live link (company_approved_not_activated).
_INVITED = case((_LINK.c.expires_at > func.now(), 1), else_=0)
_PENDING_SORT_KEY = "invited,created_at"


def _company_files_to_delete(
    company_profile: CompanyProfile, retention: ContractRetention | None
) -> list[str]:
    """The company's storage keys, less those the contract retention takes over.

    Read before the company row is deleted. The retained keys must never be
    deleted here: the nightly purge deletes them after ``retain_until``.
    """
    keep = retention.keys if retention else frozenset()
    return [
        key
        for key in (
            company_profile.logo_url,
            company_profile.agreement_signature_url,
            company_profile.contract_pdf_url,
        )
        if key and key not in keep
    ]


def _delete_files_after_commit(keys: list[str]) -> None:
    """Delete storage files (best-effort) once the deletion has committed.

    Before the commit, a rollback would leave the company pointing at files
    that are gone.
    """
    if not keys:
        return
    storage = get_storage_provider()

    async def delete() -> None:
        for key in keys:
            await delete_file_best_effort(storage, key, _logger)

    defer_after_commit(delete)


async def list_pending_companies(
    session: AsyncSession,
    *,
    cursor: str | None = None,
    limit: int | None = None,
) -> CursorPage[PendingCompanyRead]:
    """One page of pending companies (inactive COMPANY users).

    Those awaiting approval come first, then the approved ones whose owner
    hasn't activated (``invitation_sent``); newest first within each. An
    approved company whose link expired awaits the admin again and is marked
    ``link_expired``.
    """
    page_size = clamp_limit(limit)
    query = apply_cursor(
        select(
            User,
            CompanyProfile,
            _INVITED.label("invited"),
            _LINK.c.expires_at.label("link_expires_at"),
        )
        .join(CompanyProfile, User.id == CompanyProfile.user_id)
        .outerjoin(_LINK, _LINK.c.user_id == User.id)
        .where(User.role == UserRole.COMPANY, User.is_active == False),  # noqa: E712
        sort_col=_INVITED,  # pyright: ignore[reportArgumentType]
        direction="asc",
        secondary_col=User.created_at,  # pyright: ignore[reportArgumentType]
        secondary_direction="desc",
        id_col=User.id,  # pyright: ignore[reportArgumentType]
        sort_key=_PENDING_SORT_KEY,
        cursor=cursor,
        limit=page_size,
    )
    rows = list((await session.execute(query)).all())
    return build_cursor_page(
        rows,
        serializer=lambda row: PendingCompanyRead(
            user=UserRead.model_validate(row[0]),
            company_profile=CompanyProfileRead.model_validate(row[1]),
            invitation_sent=bool(row.invited),
            link_expired=row.link_expires_at is not None and not row.invited,
        ),
        cursor_key=lambda row: (int(row.invited), row[0].created_at, row[0].id),
        limit=page_size,
        sort_key=_PENDING_SORT_KEY,
    )


async def count_companies_awaiting_approval(session: AsyncSession) -> int:
    """How many registered companies still wait for the admin's approval
    (``company_awaiting_approval``), in one statement."""
    query = (
        select(func.count())
        .select_from(User)
        .join(CompanyProfile, User.id == CompanyProfile.user_id)  # pyright: ignore[reportArgumentType]
        .where(company_awaiting_approval())
    )
    return (await session.execute(query)).scalar_one()


async def reject_company(
    company_user_id: int,
    session: AsyncSession,
    *,
    actor_user_id: int | None = None,
    ip_address: str | None = None,
) -> None:
    """Reject a company registration by deleting the user and company profile.

    Raises:
        CompanyNotFoundError: If company user not found
        CompanyNotPendingError: If already approved or not a COMPANY user
    """
    user = await validate_company_user_pending(company_user_id, session)

    company_profile = user.company_profile

    # Queued before the user row is deleted below — the outbox row carries its
    # own copy of the address, so the cascade can't take the email with it.
    company_name = company_profile.name or ""
    await queue_email(
        session,
        to=user.email,
        **build_rejection_email(company_name).as_message(),
    )

    rejected_target_id = company_profile.id
    # Pending, but approved before (its link expired): a contract was sent.
    retention = plan_contract_retention(
        company_profile,
        approved=await company_was_approved(session, company_profile, active=False),
    )
    files = _company_files_to_delete(company_profile, retention)

    # CompanyProfile, ActivationToken, RefreshToken, PasswordResetToken all
    # cascade from user.id at the DB level — see migration
    # c4d2a8f1e9b7_fk_cascade_company_user_chain.
    await session.delete(user)
    await session.flush()

    if retention:
        await retain_contract_documents(
            session, retention, actor_user_id=actor_user_id, ip_address=ip_address
        )
    _delete_files_after_commit(files)

    await record_audit_event(
        session,
        actor_user_id=actor_user_id,
        action="company.reject",
        target_type="CompanyProfile",
        target_id=rejected_target_id,
        ip_address=ip_address,
    )


async def list_active_companies(
    session: AsyncSession,
    *,
    cursor: str | None = None,
    limit: int | None = None,
    sort: Literal["name", "created_at"] = "created_at",
    order: Literal["asc", "desc"] = "desc",
) -> CursorPage[ActiveCompanyRead]:
    """One page of active companies, sorted by `sort`/`order`.

    Includes both company users that have been approved (is_active=True) and
    admin-created profiles that have no user account yet (user_id=None).
    """
    page_size = clamp_limit(limit)
    sort_col = CompanyProfile.name if sort == "name" else CompanyProfile.created_at
    query = apply_cursor(
        select(CompanyProfile, User)
        .outerjoin(User, CompanyProfile.user_id == User.id)  # pyright: ignore[reportArgumentType]
        .where(
            (CompanyProfile.user_id == None)  # noqa: E711 — orphan profiles (IS NULL)
            | (  # pyright: ignore[reportOperatorIssue]
                (User.role == UserRole.COMPANY) & (User.is_active == True)  # noqa: E712
            )
        ),
        sort_col=sort_col,  # pyright: ignore[reportArgumentType]
        id_col=CompanyProfile.id,  # pyright: ignore[reportArgumentType]
        cursor=cursor,
        limit=page_size,
        sort_key=sort,
        direction=order,
    )
    rows = list((await session.execute(query)).all())
    return build_cursor_page(
        rows,
        serializer=lambda row: ActiveCompanyRead(
            user=UserRead.model_validate(row[1]) if row[1] is not None else None,
            company_profile=CompanyProfileRead.model_validate(row[0]),
        ),
        cursor_key=lambda row: (
            row[0].name if sort == "name" else row[0].created_at,
            row[0].id,
        ),
        limit=page_size,
        sort_key=sort,
    )


async def delete_active_company(
    company_user_id: int,
    session: AsyncSession,
    *,
    actor_user_id: int | None = None,
    ip_address: str | None = None,
) -> None:
    """Hard-delete a company. DB cascades through dependent rows.

    An approved company's signed contract (PDF and signature) stays in
    storage, listed in ``retained_document`` (``retained_documents.py``)
    until 7 years after the end of the tax year; its other files are deleted
    after commit.

    CompanyProfile, Job, Application, ActivationToken, RefreshToken, and
    PasswordResetToken all cascade from user.id / companyprofile.id at the
    DB level (migration c4d2a8f1e9b7).

    Raises:
        CompanyNotFoundError: If no COMPANY user with that ID exists
    """
    result = await session.execute(
        select(User, CompanyProfile)
        .join(CompanyProfile, User.id == CompanyProfile.user_id)  # pyright: ignore[reportArgumentType]
        .where(User.id == company_user_id, User.role == UserRole.COMPANY)
    )
    row = result.one_or_none()
    if not row:
        raise CompanyNotFoundError(f"Company user with ID {company_user_id} not found")
    user, cp = row
    cp_id = cp.id
    retention = plan_contract_retention(
        cp, approved=await company_was_approved(session, cp, active=user.is_active)
    )
    files = _company_files_to_delete(cp, retention)

    await audit_application_deletes(
        session,
        Application.job_id.in_(select(Job.id).where(Job.company_id == cp_id)),  # pyright: ignore[reportAttributeAccessIssue,reportArgumentType]
        actor_user_id=actor_user_id,
        ip_address=ip_address,
        cause="company_delete",
    )
    await session.delete(user)
    await session.flush()

    if retention:
        await retain_contract_documents(
            session, retention, actor_user_id=actor_user_id, ip_address=ip_address
        )
    _delete_files_after_commit(files)

    await record_audit_event(
        session,
        actor_user_id=actor_user_id,
        action="company.delete",
        target_type="CompanyProfile",
        target_id=cp_id,
        ip_address=ip_address,
    )
