"""Admin notes on an application: internal, never shown to the candidate.

Several dated, attributed notes per application live in ``application_note``.
The deprecated ``application.admin_notes`` column is still written by the legacy
endpoints (expand phase) and mirrored into one ``is_legacy`` row by
:func:`sync_legacy_note`. Audit rows never carry a note's text: they outlive
erasure, the text is free-form and may hold personal data.
"""

from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from rs_shared.models import Application, ApplicationNote, User
from rs_shared.schemas import ApplicationNoteRead, ApplicationRead
from rs_shared.services.exceptions import (
    ApplicationNoteNotFoundError,
    ApplicationNotFoundError,
)
from rs_shared.services.utils.audit import record_audit_event

_NOTE_TARGET = "ApplicationNote"


def _read(note: ApplicationNote, author_email: str | None) -> ApplicationNoteRead:
    return ApplicationNoteRead(
        id=note.id,  # pyright: ignore[reportArgumentType]
        application_id=note.application_id,
        author_user_id=note.author_user_id,
        author_email=author_email,
        body=note.body,
        is_legacy=note.is_legacy,
        created_at=note.created_at,
        edited_at=note.edited_at,
    )


async def _require_application(session: AsyncSession, application_id: int) -> None:
    found = await session.scalar(
        select(Application.id).where(Application.id == application_id)  # pyright: ignore[reportArgumentType]
    )
    if found is None:
        raise ApplicationNotFoundError(
            f"Application with ID {application_id} not found"
        )


async def _get_note(
    session: AsyncSession, application_id: int, note_id: int
) -> ApplicationNote:
    note = (
        await session.execute(
            select(ApplicationNote).where(
                ApplicationNote.id == note_id,  # pyright: ignore[reportArgumentType]
                ApplicationNote.application_id == application_id,  # pyright: ignore[reportArgumentType]
            )
        )
    ).scalar_one_or_none()
    if note is None:
        raise ApplicationNoteNotFoundError(
            f"Note {note_id} not found on application {application_id}"
        )
    return note


async def _author_email(session: AsyncSession, user_id: int | None) -> str | None:
    if user_id is None:
        return None
    return await session.scalar(select(User.email).where(User.id == user_id))  # pyright: ignore[reportArgumentType]


async def list_application_notes(
    application_id: int, session: AsyncSession
) -> list[ApplicationNoteRead]:
    """Notes on an application, newest first, with author emails in one query.

    Raises:
        ApplicationNotFoundError: If the application does not exist.
    """
    await _require_application(session, application_id)
    rows = (
        await session.execute(
            select(ApplicationNote, User.email)
            .join(User, User.id == ApplicationNote.author_user_id, isouter=True)  # pyright: ignore[reportArgumentType]
            .where(ApplicationNote.application_id == application_id)  # pyright: ignore[reportArgumentType]
            .order_by(
                ApplicationNote.created_at.desc(),  # pyright: ignore[reportAttributeAccessIssue]
                ApplicationNote.id.desc(),  # pyright: ignore[reportAttributeAccessIssue]
            )
        )
    ).all()
    return [_read(note, email) for note, email in rows]


async def create_application_note(
    application_id: int,
    body: str,
    session: AsyncSession,
    actor_user_id: int | None = None,
    ip_address: str | None = None,
) -> ApplicationNoteRead:
    """Add a note. ``body`` is stored stripped.

    Raises:
        ApplicationNotFoundError: If the application does not exist.
    """
    await _require_application(session, application_id)
    note = ApplicationNote(
        application_id=application_id,
        author_user_id=actor_user_id,
        body=body.strip(),
    )
    session.add(note)
    await session.flush()
    await record_audit_event(
        session,
        actor_user_id=actor_user_id,
        action="application.note_create",
        target_type=_NOTE_TARGET,
        target_id=note.id,  # pyright: ignore[reportArgumentType]
        detail=f"application_id={application_id}",
        ip_address=ip_address,
    )
    return _read(note, await _author_email(session, actor_user_id))


async def update_application_note(
    application_id: int,
    note_id: int,
    body: str,
    session: AsyncSession,
    actor_user_id: int | None = None,
    ip_address: str | None = None,
) -> ApplicationNoteRead:
    """Edit a note's body. Any admin may edit any note.

    ``edited_at`` is set only when the stored text actually changes; saving the
    same text is a no-op (no timestamp, no audit row).

    Raises:
        ApplicationNoteNotFoundError: If the note is missing or on another application.
    """
    note = await _get_note(session, application_id, note_id)
    body = body.strip()
    if note.body != body:
        note.body = body
        note.edited_at = datetime.now(timezone.utc)
        await session.flush()
        await record_audit_event(
            session,
            actor_user_id=actor_user_id,
            action="application.note_update",
            target_type=_NOTE_TARGET,
            target_id=note_id,
            detail=f"application_id={application_id}",
            ip_address=ip_address,
        )
    return _read(note, await _author_email(session, note.author_user_id))


async def delete_application_note(
    application_id: int,
    note_id: int,
    session: AsyncSession,
    actor_user_id: int | None = None,
    ip_address: str | None = None,
) -> None:
    """Delete a note. Any admin may delete any note.

    Raises:
        ApplicationNoteNotFoundError: If the note is missing or on another application.
    """
    note = await _get_note(session, application_id, note_id)
    await session.delete(note)
    await session.flush()
    await record_audit_event(
        session,
        actor_user_id=actor_user_id,
        action="application.note_delete",
        target_type=_NOTE_TARGET,
        target_id=note_id,
        detail=f"application_id={application_id}",
        ip_address=ip_address,
    )


async def sync_legacy_note(
    session: AsyncSession,
    application: Application,
    text: str | None,
    actor_id: int | None,
) -> None:
    """Mirror ``application.admin_notes`` into the application's ``is_legacy`` row.

    Dual-write for the expand phase, in the caller's transaction. Text with
    content upserts the legacy row (``edited_at`` is set only if the body
    changed; inserted with ``actor_id`` as author). Empty, blank or None
    removes it, matching the migration's backfill, which skips blank notes.
    The text is copied verbatim, never trimmed.
    """
    legacy = (
        await session.execute(
            select(ApplicationNote).where(
                ApplicationNote.application_id == application.id,  # pyright: ignore[reportArgumentType]
                ApplicationNote.is_legacy.is_(True),  # pyright: ignore[reportAttributeAccessIssue]
            )
        )
    ).scalar_one_or_none()
    if text is None or not text.strip():
        if legacy is not None:
            await session.delete(legacy)
        return
    if legacy is None:
        session.add(
            ApplicationNote(
                application_id=application.id,  # pyright: ignore[reportArgumentType]
                author_user_id=actor_id,
                body=text,
                is_legacy=True,
            )
        )
    elif legacy.body != text:
        legacy.body = text
        legacy.edited_at = datetime.now(timezone.utc)


async def update_application_notes(
    application_id: int,
    admin_notes: str | None,
    session: AsyncSession,
    actor_user_id: int | None = None,
    ip_address: str | None = None,
) -> ApplicationRead:
    """Legacy single-note write: sets the deprecated column and mirrors it.

    Distinct from `update_application_status` — skips the status-transition
    checks and rejection email, since notes are an internal admin annotation
    rather than a candidate-facing state change. The edit is audited without
    the text, which is free-form and may hold personal data.

    Raises:
        ApplicationNotFoundError: If application not found.
    """
    result = await session.execute(
        select(Application).where(Application.id == application_id)  # pyright: ignore[reportArgumentType]
    )
    application = result.scalar_one_or_none()
    if not application:
        raise ApplicationNotFoundError(
            f"Application with ID {application_id} not found"
        )

    if application.admin_notes != admin_notes:
        await record_audit_event(
            session,
            actor_user_id=actor_user_id,
            action="application.notes_update",
            target_type="Application",
            target_id=application_id,
            ip_address=ip_address,
        )
    application.admin_notes = admin_notes
    application.updated_at = datetime.now(timezone.utc)
    await sync_legacy_note(session, application, admin_notes, actor_user_id)
    await session.flush()
    await session.refresh(application)
    return ApplicationRead.model_validate(application)
