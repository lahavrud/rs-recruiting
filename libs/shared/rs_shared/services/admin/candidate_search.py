"""The admin's person search: find a candidate by name or phone from anywhere.

The match is ``candidate_matches_search`` (``_filters.py``), the same rule as
the candidates and applications lists: name and email as a case-insensitive
substring, the phone on digits only with +972 read as a leading 0. One rule, so
a number found in one place is found in every other.

Why no index (measured 2026-12-26 on Postgres 16, a synthetic table shaped like
``candidateprofile``):

- The columns are short (a name, an email, a phone), the table holds one row
  per person, and a hit list is capped at ``SEARCH_LIMIT``.
- At 1,000 rows the sequential scan takes about 2 ms for a name and 9 ms for a
  phone (the phone is normalised per row by ``regexp_replace``). At 100,000
  rows it takes 155 ms and 300 ms.
- ``pg_trgm`` GIN indexes on ``full_name``, ``email`` and the two digit forms of
  ``phone`` bring 100,000 rows under 1 ms. That costs a ``CREATE EXTENSION`` in
  the migration chain and in ``init_db``, and four GIN indexes kept on every
  candidate write. It is worth it from roughly 20,000 candidates, not at today's
  hundreds; the ``EXPLAIN ANALYZE`` numbers are in the PR that added this module.
"""

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from rs_shared.models import Application, CandidateProfile, Job
from rs_shared.schemas import CandidateSearchApplication, CandidateSearchHit
from rs_shared.services.admin._filters import (
    candidate_matches_search,
    candidate_not_deleted,
)

# A search shows at most this many people: a name common enough to pass it
# wants more letters, not a longer list.
SEARCH_LIMIT = 10


async def search_candidates(
    session: AsyncSession, q: str, *, limit: int = SEARCH_LIMIT
) -> list[CandidateSearchHit]:
    """People whose name, email or phone matches ``q``, by name, with applications.

    Deleted (tombstoned) candidates never match: their name, email and phone
    are scrubbed, so there is nothing of theirs left to find.
    """
    q = q.strip()
    if not q:
        return []
    people = list(
        (
            await session.execute(
                select(CandidateProfile)
                .where(candidate_not_deleted(), candidate_matches_search(q))
                .order_by(CandidateProfile.full_name, CandidateProfile.id)  # pyright: ignore[reportArgumentType]
                .limit(limit)
            )
        )
        .scalars()
        .all()
    )
    if not people:
        return []

    by_candidate: dict[int, list[CandidateSearchApplication]] = {
        p.id: [] for p in people if p.id is not None
    }
    rows = await session.execute(
        select(
            Application.id,
            Application.candidate_id,
            Application.job_id,
            Application.status,
            Job.title,
        )
        .join(Job, Application.job_id == Job.id)  # pyright: ignore[reportArgumentType]
        .where(Application.candidate_id.in_(list(by_candidate)))  # pyright: ignore[reportAttributeAccessIssue]
        .order_by(Application.created_at.desc(), Application.id.desc())  # pyright: ignore[reportAttributeAccessIssue]
    )
    for app_id, candidate_id, job_id, status, title in rows.all():
        by_candidate[candidate_id].append(
            CandidateSearchApplication(
                id=app_id, job_id=job_id, job_title=title, status=status
            )
        )

    return [
        CandidateSearchHit(
            id=p.id,  # pyright: ignore[reportArgumentType]
            full_name=p.full_name,
            phone=p.phone,
            email=p.email,
            linkedin_url=p.linkedin_url,
            resume_path=p.resume_path,
            applications=by_candidate[p.id],  # pyright: ignore[reportArgumentType]
        )
        for p in people
    ]
