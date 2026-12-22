"""Tests for the ApplicationNote model's foreign keys and legacy-row index."""

import pytest
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from rs_shared.models import Application, ApplicationNote, User


async def _note(
    session: AsyncSession,
    application: Application,
    author: User | None = None,
    **kwargs,
) -> ApplicationNote:
    note = ApplicationNote(
        application_id=application.id,
        author_user_id=author.id if author else None,
        body=kwargs.pop("body", "n"),
        **kwargs,
    )
    session.add(note)
    await session.commit()
    await session.refresh(note)
    return note


@pytest.mark.asyncio
async def test_notes_cascade_when_application_is_deleted(
    session: AsyncSession, application: Application
):
    await _note(session, application)
    await session.delete(await session.get(Application, application.id))
    await session.commit()

    assert (await session.execute(select(ApplicationNote))).first() is None


@pytest.mark.asyncio
async def test_author_is_set_null_when_user_is_deleted(
    session: AsyncSession, application: Application, admin_user: User
):
    note = await _note(session, application, admin_user)
    assert note.author_user_id == admin_user.id
    note_id = note.id

    await session.delete(await session.get(User, admin_user.id))
    await session.commit()
    session.expire_all()

    kept = await session.get(ApplicationNote, note_id)
    assert kept is not None and kept.author_user_id is None


@pytest.mark.asyncio
async def test_only_one_legacy_note_per_application(
    session: AsyncSession, application: Application
):
    await _note(session, application, is_legacy=True)
    # Native notes are unlimited; a second legacy row is not allowed.
    await _note(session, application)
    await _note(session, application)
    with pytest.raises(IntegrityError):
        await _note(session, application, is_legacy=True)
    await session.rollback()


@pytest.mark.asyncio
async def test_defaults(session: AsyncSession, application: Application):
    note = await _note(session, application)
    assert note.is_legacy is False
    assert note.edited_at is None
    assert note.created_at is not None
