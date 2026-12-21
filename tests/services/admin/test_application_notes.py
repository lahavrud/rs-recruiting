"""Tests for admin notes on an application."""

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from rs_shared.enums import ApplicationStatus
from rs_shared.models import (
    Application,
    ApplicationNote,
    AuditLog,
    CandidateProfile,
    User,
)
from rs_shared.schemas import ApplicationRead
from rs_shared.services.admin.application_notes import (
    create_application_note,
    delete_application_note,
    list_application_notes,
    update_application_note,
    update_application_notes,
)
from rs_shared.services.admin.applications import update_application_status
from rs_shared.services.exceptions import (
    ApplicationNoteNotFoundError,
    ApplicationNotFoundError,
)
from tests.conftest import audit_rows


@pytest.mark.asyncio
async def test_update_application_notes_persists_text(
    session: AsyncSession, application: Application
):
    """Overwrites admin_notes without changing status."""
    result = await update_application_notes(
        application.id, "Looks promising — schedule call.", session
    )
    await session.commit()

    assert isinstance(result, ApplicationRead)
    assert result.admin_notes == "Looks promising — schedule call."
    assert result.status == ApplicationStatus.PENDING_ADMIN_REVIEW  # untouched


@pytest.mark.asyncio
async def test_update_application_notes_clears_to_none(
    session: AsyncSession, application: Application
):
    await update_application_notes(application.id, "first pass", session)
    await session.commit()
    cleared = await update_application_notes(application.id, None, session)
    await session.commit()
    assert cleared.admin_notes is None


@pytest.mark.asyncio
async def test_update_application_notes_not_found(session: AsyncSession):
    with pytest.raises(ApplicationNotFoundError):
        await update_application_notes(99999, "x", session)


@pytest.mark.asyncio
async def test_notes_edit_is_audited_without_the_text(
    session: AsyncSession, application: Application, admin_user: User
):
    await update_application_notes(
        application.id, "private remark", session, admin_user.id
    )
    await session.commit()

    [row] = await audit_rows("application.notes_update")
    assert (row.target_type, row.target_id) == ("Application", application.id)
    assert (row.actor_user_id, row.detail) == (admin_user.id, None)


@pytest.mark.asyncio
async def test_saving_unchanged_notes_writes_no_row(
    session: AsyncSession, application: Application
):
    await update_application_notes(application.id, None, session, 9)
    await session.commit()

    assert await audit_rows("application.notes_update") == []


# ==================== per-application notes (application_note) ====================


async def _audit_for_notes() -> list[AuditLog]:
    return [
        row
        for action in ("note_create", "note_update", "note_delete")
        for row in await audit_rows(f"application.{action}")
    ]


@pytest.mark.asyncio
async def test_create_note_strips_body_and_audits_without_it(
    session: AsyncSession, application: Application, admin_user: User
):
    note = await create_application_note(
        application.id, "  private remark \n", session, admin_user.id, "1.2.3.4"
    )
    await session.commit()

    assert note.body == "private remark"
    assert note.author_user_id == admin_user.id
    assert note.author_email == admin_user.email
    assert note.is_legacy is False and note.edited_at is None
    [row] = await audit_rows("application.note_create")
    assert (row.target_type, row.target_id) == ("ApplicationNote", note.id)
    assert row.detail == f"application_id={application.id}"
    assert row.actor_user_id == admin_user.id


@pytest.mark.asyncio
async def test_create_note_unknown_application(session: AsyncSession):
    with pytest.raises(ApplicationNotFoundError):
        await create_application_note(99999, "x", session)


@pytest.mark.asyncio
async def test_list_notes_newest_first_with_authors(
    session: AsyncSession, application: Application, admin_user: User
):
    first = await create_application_note(application.id, "one", session, admin_user.id)
    second = await create_application_note(application.id, "two", session, None)
    await session.commit()

    notes = await list_application_notes(application.id, session)
    assert [n.id for n in notes] == [second.id, first.id]
    assert notes[0].author_email is None
    assert notes[1].author_email == admin_user.email


@pytest.mark.asyncio
async def test_list_notes_unknown_application(session: AsyncSession):
    with pytest.raises(ApplicationNotFoundError):
        await list_application_notes(99999, session)


@pytest.mark.asyncio
async def test_update_note_sets_edited_at_only_when_body_changes(
    session: AsyncSession, application: Application, admin_user: User
):
    note = await create_application_note(application.id, "v1", session, admin_user.id)
    await session.commit()

    same = await update_application_note(
        application.id, note.id, " v1 ", session, admin_user.id
    )
    await session.commit()
    assert same.edited_at is None
    assert await audit_rows("application.note_update") == []

    changed = await update_application_note(
        application.id, note.id, "v2", session, admin_user.id
    )
    await session.commit()
    assert changed.body == "v2" and changed.edited_at is not None
    [row] = await audit_rows("application.note_update")
    assert row.detail == f"application_id={application.id}"


@pytest.mark.asyncio
async def test_any_admin_can_edit_and_delete_any_note(
    session: AsyncSession, application: Application, admin_user: User
):
    note = await create_application_note(application.id, "mine", session, admin_user.id)
    await update_application_note(application.id, note.id, "theirs", session, 777)
    await delete_application_note(application.id, note.id, session, 777)
    await session.commit()

    assert await list_application_notes(application.id, session) == []
    [row] = await audit_rows("application.note_delete")
    assert (row.actor_user_id, row.target_id) == (777, note.id)


@pytest.mark.asyncio
async def test_note_ops_reject_a_note_of_another_application(
    session: AsyncSession, application: Application, published_job
):
    candidate = CandidateProfile(full_name="Other", email="o@test.com", phone="05")
    session.add(candidate)
    await session.flush()
    other = Application(job_id=published_job.id, candidate_id=candidate.id)
    session.add(other)
    await session.flush()
    note = await create_application_note(other.id, "x", session)
    await session.commit()

    with pytest.raises(ApplicationNoteNotFoundError):
        await update_application_note(application.id, note.id, "y", session)
    with pytest.raises(ApplicationNoteNotFoundError):
        await delete_application_note(application.id, note.id, session)
    with pytest.raises(ApplicationNoteNotFoundError):
        await delete_application_note(application.id, 99999, session)


@pytest.mark.asyncio
async def test_audit_rows_never_contain_a_note_body(
    session: AsyncSession, application: Application
):
    secret = "SECRET-BODY-TEXT"
    note = await create_application_note(application.id, secret, session, 1)
    await update_application_note(application.id, note.id, secret + "2", session, 1)
    await delete_application_note(application.id, note.id, session, 1)
    await update_application_notes(application.id, secret + "3", session, 1)
    await session.commit()

    rows = await _audit_for_notes() + await audit_rows("application.notes_update")
    assert len(rows) == 4
    assert all("SECRET" not in (r.detail or "") for r in rows)


async def _legacy_rows(session: AsyncSession, application_id: int):
    return (
        (
            await session.execute(
                select(ApplicationNote).where(
                    ApplicationNote.application_id == application_id,  # pyright: ignore[reportArgumentType]
                    ApplicationNote.is_legacy.is_(True),  # pyright: ignore[reportAttributeAccessIssue]
                )
            )
        )
        .scalars()
        .all()
    )


@pytest.mark.asyncio
async def test_legacy_write_mirrors_set_update_clear(
    session: AsyncSession, application: Application, admin_user: User
):
    await update_application_notes(application.id, " first \n", session, admin_user.id)
    await session.commit()
    [row] = await _legacy_rows(session, application.id)
    assert row.body == " first \n"  # verbatim: the legacy mirror is not trimmed
    assert (row.author_user_id, row.edited_at) == (admin_user.id, None)

    await update_application_notes(application.id, " first \n", session, 5)
    await session.commit()
    session.expire_all()
    [row] = await _legacy_rows(session, application.id)
    assert row.edited_at is None  # unchanged text: not an edit

    await update_application_notes(application.id, "second", session, 5)
    await session.commit()
    session.expire_all()
    [row] = await _legacy_rows(session, application.id)
    assert row.body == "second" and row.edited_at is not None
    assert row.author_user_id == admin_user.id  # author kept

    await update_application_notes(application.id, None, session, 5)
    await session.commit()
    session.expire_all()
    assert await _legacy_rows(session, application.id) == []
    refreshed = await session.get(Application, application.id)
    assert refreshed is not None and refreshed.admin_notes is None


@pytest.mark.asyncio
async def test_legacy_write_leaves_native_notes_alone(
    session: AsyncSession, application: Application
):
    native = await create_application_note(application.id, "native", session)
    await update_application_notes(application.id, "legacy", session)
    await update_application_notes(application.id, "", session)
    await session.commit()

    notes = await list_application_notes(application.id, session)
    assert [(n.id, n.is_legacy) for n in notes] == [(native.id, False)]


@pytest.mark.asyncio
async def test_status_update_with_notes_mirrors_into_legacy_row(
    session: AsyncSession, application: Application, admin_user: User
):
    await update_application_status(
        application.id,
        ApplicationStatus.IN_ADMIN_REVIEW,
        session,
        admin_notes="from status",
        actor_user_id=admin_user.id,
    )
    await session.commit()

    [row] = await _legacy_rows(session, application.id)
    assert (row.body, row.author_user_id) == ("from status", admin_user.id)
