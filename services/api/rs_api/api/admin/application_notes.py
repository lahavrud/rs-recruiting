"""Admin endpoints for per-application notes."""

from fastapi import APIRouter, Depends, Request, status
from sqlalchemy.ext.asyncio import AsyncSession

from rs_api.infrastructure.dependencies import client_ip, get_current_admin
from rs_api.infrastructure.error_handling import service_exception_to_http
from rs_shared.core.infrastructure.database import get_session
from rs_shared.core.infrastructure.transactions import transactional
from rs_shared.models import User
from rs_shared.schemas import ApplicationNoteBody, ApplicationNoteRead
from rs_shared.services.admin.application_notes import (
    create_application_note,
    delete_application_note,
    list_application_notes,
    update_application_note,
)
from rs_shared.services.exceptions import (
    ApplicationNoteNotFoundError,
    ApplicationNotFoundError,
)

router = APIRouter(prefix="/api/admin", tags=["admin"])


@router.get(
    "/applications/{application_id}/notes",
    response_model=list[ApplicationNoteRead],
)
async def list_application_notes_endpoint(
    application_id: int,
    current_admin: User = Depends(get_current_admin),
    session: AsyncSession = Depends(get_session),
) -> list[ApplicationNoteRead]:
    """Notes on an application, newest first (a plain list: there are few)."""
    try:
        return await list_application_notes(application_id, session)
    except ApplicationNotFoundError as exc:
        raise service_exception_to_http(exc) from exc


@router.post(
    "/applications/{application_id}/notes",
    response_model=ApplicationNoteRead,
    status_code=status.HTTP_201_CREATED,
)
async def create_application_note_endpoint(
    application_id: int,
    body: ApplicationNoteBody,
    request: Request,
    current_admin: User = Depends(get_current_admin),
    session: AsyncSession = Depends(get_session),
) -> ApplicationNoteRead:
    """Add a note authored by the calling admin."""
    try:
        async with transactional(session):
            return await create_application_note(
                application_id,
                body.body,
                session,
                actor_user_id=current_admin.id,
                ip_address=client_ip(request),
            )
    except ApplicationNotFoundError as exc:
        raise service_exception_to_http(exc) from exc


@router.patch(
    "/applications/{application_id}/notes/{note_id}",
    response_model=ApplicationNoteRead,
)
async def update_application_note_endpoint(
    application_id: int,
    note_id: int,
    body: ApplicationNoteBody,
    request: Request,
    current_admin: User = Depends(get_current_admin),
    session: AsyncSession = Depends(get_session),
) -> ApplicationNoteRead:
    """Edit a note's text. Any admin may edit any note."""
    try:
        async with transactional(session):
            return await update_application_note(
                application_id,
                note_id,
                body.body,
                session,
                actor_user_id=current_admin.id,
                ip_address=client_ip(request),
            )
    except ApplicationNoteNotFoundError as exc:
        raise service_exception_to_http(exc) from exc


@router.delete(
    "/applications/{application_id}/notes/{note_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
async def delete_application_note_endpoint(
    application_id: int,
    note_id: int,
    request: Request,
    current_admin: User = Depends(get_current_admin),
    session: AsyncSession = Depends(get_session),
) -> None:
    """Delete a note. Any admin may delete any note."""
    try:
        async with transactional(session):
            await delete_application_note(
                application_id,
                note_id,
                session,
                actor_user_id=current_admin.id,
                ip_address=client_ip(request),
            )
    except ApplicationNoteNotFoundError as exc:
        raise service_exception_to_http(exc) from exc
