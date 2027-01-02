"""What dates a person in the admin: their latest activity, on the candidates
list's rows and on the person page alike (one definition, so they agree).

"Activity" is something that happened in the person's record or application
flow (decided 2026-12-28): their sign-up, a change to one of their applications
(a stage move included), a note on one, and the audited actions in
``_ACTIVITY_ACTIONS``. Never someone merely looking at the record.

Split out of ``candidate_list.py`` to keep it under the 300-line cap.
"""

from datetime import datetime

from sqlalchemy import ColumnElement, Select, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from rs_shared.models import Application, ApplicationNote, AuditLog, CandidateProfile

# The audit actions on a person that count as their activity: what the person
# did (profile edits, consents given while applying, a CV replaced or removed,
# their own data export and account deletion) and a CV the team replaced for
# them. An allowlist, not every row on the profile: reading a record is not
# activity, so an admin opening a CV (``candidate.resume_view``) must not move
# the person to the top of "latest activity" or change the date on their row.
# The team's tombstone and the nightly purge are not the person's doing either.
# A new audit action on ``CandidateProfile`` counts only once it is added here.
_ACTIVITY_ACTIONS = (
    "candidate.profile_update",
    "candidate.resume_replace",
    "candidate.resume_remove",
    "candidate.consent",
    "candidate.terms_accept",
    "candidate_register_via_apply",
    "candidate.data_export_request",
    "candidate.data_export_download",
    "account_deletion_requested",
    "account_deleted",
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
    .where(
        AuditLog.target_type == "CandidateProfile",  # pyright: ignore[reportArgumentType]
        AuditLog.action.in_(_ACTIVITY_ACTIONS),  # pyright: ignore[reportAttributeAccessIssue]
    )
    .group_by(AuditLog.target_id)
    .subquery("audit_activity")
)


def last_activity_of() -> ColumnElement[datetime]:
    """The latest of the sign-up, application changes, notes and own actions.

    ``GREATEST`` skips NULLs, so a person with no applications or audit rows is
    dated by their sign-up. Valid only on a statement passed to ``join_activity``.
    """
    return func.greatest(
        CandidateProfile.created_at,
        _APPLICATION_ACTIVITY.c.at,
        _NOTE_ACTIVITY.c.at,
        _AUDIT_ACTIVITY.c.at,
    )


def join_activity(stmt: Select) -> Select:
    """Outer-join the three per-person aggregates ``last_activity_of`` reads."""
    for activity in (_APPLICATION_ACTIVITY, _NOTE_ACTIVITY, _AUDIT_ACTIVITY):
        stmt = stmt.outerjoin(
            activity,
            activity.c.candidate_id == CandidateProfile.id,  # pyright: ignore[reportArgumentType]
        )
    return stmt


async def last_activity_at(session: AsyncSession, candidate_id: int) -> datetime:
    """One person's last activity, as their list row shows it, in one statement.

    The person page reads it (``GET /api/admin/candidates/{id}``). The filter on
    the profile id reaches each aggregate through the join, so only that
    person's rows are read.
    """
    stmt = join_activity(
        select(last_activity_of()).where(CandidateProfile.id == candidate_id)  # pyright: ignore[reportArgumentType]
    )
    return (await session.execute(stmt)).scalar_one()
