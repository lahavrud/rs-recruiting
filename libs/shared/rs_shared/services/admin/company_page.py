"""The admin's page for one company: profile, account state, jobs, delete impact."""

from datetime import datetime, timezone

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from rs_shared.models import ActivationToken, Application, CompanyProfile, Job, User
from rs_shared.schemas import CompanyProfileRead
from rs_shared.schemas.admin_company_page import (
    AdminCompanyPage,
    CompanyAccountState,
    CompanyDeleteImpact,
    CompanyPageJob,
)
from rs_shared.services.exceptions import CompanyNotFoundError


async def get_company_page(
    session: AsyncSession, profile_id: int, *, now: datetime | None = None
) -> AdminCompanyPage:
    """One company as the admin's page shows it, by its profile id.

    Four small queries, none per job: the profile with its user, the latest
    unused activation link (only for an inactive user), the jobs, and the
    applications count.

    ``now`` is the clock for the activation link (tests pin it).

    Raises:
        CompanyNotFoundError: If no profile with that id exists.
    """
    row = (
        await session.execute(
            select(CompanyProfile, User)
            .outerjoin(User, CompanyProfile.user_id == User.id)  # pyright: ignore[reportArgumentType]
            .where(CompanyProfile.id == profile_id)  # pyright: ignore[reportArgumentType]
        )
    ).one_or_none()
    if row is None:
        raise CompanyNotFoundError(f"Company profile {profile_id} not found")
    profile, user = row

    jobs = (
        await session.execute(
            select(Job.id, Job.title, Job.status, Job.published_at, Job.created_at)
            .where(Job.company_id == profile_id)  # pyright: ignore[reportArgumentType]
            .order_by(Job.created_at.desc(), Job.id.desc())  # pyright: ignore[reportAttributeAccessIssue,reportOptionalMemberAccess]
        )
    ).all()
    applications = await session.scalar(
        select(func.count())
        .select_from(Application)
        .join(Job, Job.id == Application.job_id)  # pyright: ignore[reportArgumentType]
        .where(Job.company_id == profile_id)  # pyright: ignore[reportArgumentType]
    )

    return AdminCompanyPage(
        profile=CompanyProfileRead.model_validate(profile),
        account=await _account_state(session, user, now or datetime.now(timezone.utc)),
        jobs=[
            CompanyPageJob(
                id=j.id,
                title=j.title,
                status=j.status,
                published_at=j.published_at,
                created_at=j.created_at,
            )
            for j in jobs
        ],
        delete_impact=CompanyDeleteImpact(
            jobs=len(jobs), applications=applications or 0, users=int(user is not None)
        ),
    )


async def _account_state(
    session: AsyncSession, user: User | None, now: datetime
) -> CompanyAccountState:
    """Where the account stands; the same reading as the pending list's.

    Registration mints no activation token, only the admin's approval does, so
    an inactive user with no unused token has not been approved, and one whose
    latest unused token expired waits on the admin again
    (``company_approved_not_activated`` in ``_filters.py``).
    """
    if user is None:
        return "no_account"
    if user.is_active:
        return "active"
    expires_at = await session.scalar(
        select(func.max(ActivationToken.expires_at)).where(
            ActivationToken.user_id == user.id,  # pyright: ignore[reportArgumentType]
            ActivationToken.used == False,  # noqa: E712
        )
    )
    if expires_at is None:
        return "awaiting_approval"
    return "invited" if expires_at > now else "link_expired"
