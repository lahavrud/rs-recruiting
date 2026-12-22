"""Kernel helpers for application notes shared across service domains."""

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from rs_shared.models import Application, ApplicationNote


async def delete_notes_for_candidate(session: AsyncSession, candidate_id: int) -> None:
    """Hard-delete every admin note on the candidate's applications.

    Notes are free-form personal data about the candidate, so erasure removes
    them (the application rows themselves are kept, anonymised). Called from
    both tombstone paths. Does not commit.
    """
    await session.execute(
        delete(ApplicationNote).where(
            ApplicationNote.application_id.in_(  # pyright: ignore[reportAttributeAccessIssue]
                select(Application.id).where(Application.candidate_id == candidate_id)  # pyright: ignore[reportArgumentType]
            )
        )
    )
