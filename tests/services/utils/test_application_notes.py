"""Tests for the kernel helper that erases a candidate's notes."""

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from rs_shared.models import Application, ApplicationNote, CandidateProfile
from rs_shared.services.utils.application_notes import delete_notes_for_candidate


@pytest.mark.asyncio
async def test_deletes_only_the_candidates_notes(
    session: AsyncSession,
    application: Application,
    candidate_profile: CandidateProfile,
    published_job,
):
    other = CandidateProfile(full_name="Other", email="o@test.com", phone="050-1")
    session.add(other)
    await session.flush()
    other_app = Application(job_id=published_job.id, candidate_id=other.id)
    session.add(other_app)
    await session.flush()
    session.add_all(
        [
            ApplicationNote(application_id=application.id, body="a"),
            ApplicationNote(application_id=application.id, body="b", is_legacy=True),
            ApplicationNote(application_id=other_app.id, body="keep"),
        ]
    )
    await session.commit()

    await delete_notes_for_candidate(session, candidate_profile.id)
    await session.commit()

    bodies = (await session.execute(select(ApplicationNote.body))).scalars().all()
    assert list(bodies) == ["keep"]
    assert await session.get(Application, application.id) is not None
