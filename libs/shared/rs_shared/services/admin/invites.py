"""Admin service layer for invite token management."""

from datetime import datetime, timezone

from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from rs_shared.core.infrastructure.config import settings
from rs_shared.core.infrastructure.invite_tokens import generate_invite_token
from rs_shared.core.infrastructure.pagination import (
    CursorPage,
    apply_cursor,
    build_cursor_page,
    clamp_limit,
)
from rs_shared.core.tasks import queue_email
from rs_shared.enums import InviteTokenStatus
from rs_shared.models import InviteToken, User
from rs_shared.schemas import InviteTokenCreate, InviteTokenRead
from rs_shared.services.exceptions import (
    EmailAlreadyExistsError,
    InviteAlreadyRevokedError,
    InviteNotFoundError,
    InvitePendingForEmailError,
)
from rs_shared.services.utils.audit import record_audit_event
from rs_shared.templates.email import build_invite_html


async def _send_invite_email(
    session: AsyncSession, email: str, registration_url: str
) -> None:
    plain = (
        f"הוזמנת להירשם לפלטפורמת RS Recruiting.\n\n"
        f"לחצו על הקישור הבא להשלמת תהליך ההרשמה:\n{registration_url}\n\n"
        "שימו לב: הקישור תקף לשעתיים בלבד.\n\nבברכה,\nצוות RS Recruiting"
    )
    await queue_email(
        session,
        to=email,
        subject="הזמנה להרשמה ל-RS Recruiting",
        body=plain,
        html_body=build_invite_html(registration_url),
    )


async def _audit_invite(
    session: AsyncSession,
    record: InviteToken,
    action: str,
    actor_user_id: int | None,
    ip_address: str | None,
) -> None:
    """One row per admin action on an invite, keyed by the invite id.

    No email in ``detail``: the id ties the row to ``invite_created``, and the
    delete row is all that is left once the invite itself is gone.
    """
    await record_audit_event(
        session,
        actor_user_id=actor_user_id,
        action=action,
        target_type="invite",
        target_id=record.id,  # pyright: ignore[reportArgumentType]
        ip_address=ip_address,
    )


async def create_invite(
    admin_user_id: int,
    data: InviteTokenCreate,
    session: AsyncSession,
) -> InviteTokenRead:
    """Generate a token, store metadata in DB, send invite email."""
    normalized_email = data.email.lower().strip()
    existing_user = await session.execute(
        select(User).where(User.email == normalized_email)  # type: ignore[arg-type]  # SQLAlchemy column comparison; stubs incomplete
    )
    if existing_user.scalar_one_or_none() is not None:
        raise EmailAlreadyExistsError(normalized_email)

    # Only a live invite blocks a new one, matched ignoring case. Older rows hold
    # the address as typed (new rows store it lowercased), so "Dana@X.com" and
    # "dana@x.com" are one inbox. An expired invite stays PENDING until a listing
    # sweeps it, so the status alone refused to re-invite an address whose link
    # had run out. first(), since case-variant pairs can already exist.
    pending_invite = await session.execute(
        select(InviteToken)
        .where(
            func.lower(InviteToken.email) == normalized_email,  # pyright: ignore[reportArgumentType]
            InviteToken.status == InviteTokenStatus.PENDING,  # type: ignore[arg-type]  # SQLAlchemy column comparison; stubs incomplete
            InviteToken.expires_at > datetime.now(timezone.utc),  # pyright: ignore[reportArgumentType]
        )
        .limit(1)
    )
    if pending_invite.scalars().first() is not None:
        raise InvitePendingForEmailError(data.email)

    raw_token, token_hash, expires_at = await generate_invite_token()

    record = InviteToken(
        token_hash=token_hash,
        email=normalized_email,
        status=InviteTokenStatus.PENDING,
        created_by_admin_id=admin_user_id,
        expires_at=expires_at,
    )
    session.add(record)
    await session.flush()

    await record_audit_event(
        session,
        actor_user_id=admin_user_id,
        action="invite_created",
        target_type="invite",
        target_id=record.id,
        detail=data.email,
    )

    registration_url = f"{settings.frontend_base_url}/register?token={raw_token}"
    await _send_invite_email(session, data.email, registration_url)

    return InviteTokenRead.model_validate(record)


async def list_invites(
    session: AsyncSession,
    *,
    cursor: str | None = None,
    limit: int | None = None,
    status: InviteTokenStatus | None = None,
) -> CursorPage[InviteTokenRead]:
    """One page of invite records, newest first; marks expired ones in bulk first.

    When `status` is provided, only rows with that status are returned. The
    dashboard inbox and the invites tab both pass `status=PENDING` to count
    only open invites.
    """
    now = datetime.now(timezone.utc)
    await session.execute(
        update(InviteToken)
        .where(
            InviteToken.status == InviteTokenStatus.PENDING,  # type: ignore[arg-type]  # SQLAlchemy column comparison; stubs incomplete
            InviteToken.expires_at < now,  # type: ignore[operator]  # SQLAlchemy column comparison; stubs incomplete
        )
        .values(status=InviteTokenStatus.EXPIRED)
    )

    page_size = clamp_limit(limit)
    base = select(InviteToken)
    if status is not None:
        base = base.where(InviteToken.status == status)  # type: ignore[arg-type]  # SQLAlchemy column comparison; stubs incomplete
    query = apply_cursor(
        base,
        sort_col=InviteToken.created_at,  # pyright: ignore[reportArgumentType]
        id_col=InviteToken.id,  # pyright: ignore[reportArgumentType]
        cursor=cursor,
        limit=page_size,
    )
    rows = list((await session.execute(query)).scalars().all())
    return build_cursor_page(
        rows,
        serializer=InviteTokenRead.model_validate,
        cursor_key=lambda r: (r.created_at, r.id),
        limit=page_size,
    )


async def revoke_invite(
    token_id: int,
    session: AsyncSession,
    *,
    actor_user_id: int | None = None,
    ip_address: str | None = None,
) -> None:
    """Revoke a pending invite: mark as revoked in DB."""
    result = await session.execute(
        select(InviteToken).where(InviteToken.id == token_id)  # type: ignore[arg-type]  # SQLAlchemy column comparison; stubs incomplete
    )
    record = result.scalar_one_or_none()
    if record is None:
        raise InviteNotFoundError(f"Invite token with ID {token_id} not found")
    if record.status != InviteTokenStatus.PENDING:
        raise InviteAlreadyRevokedError(
            f"Invite {token_id} cannot be revoked (status: {record.status})"
        )

    record.status = InviteTokenStatus.REVOKED
    await session.flush()
    await _audit_invite(session, record, "invite.revoke", actor_user_id, ip_address)


async def delete_invite(
    token_id: int,
    session: AsyncSession,
    *,
    actor_user_id: int | None = None,
    ip_address: str | None = None,
) -> None:
    """Hard-delete an invite row.

    Distinct from `revoke_invite`: revoke preserves the row with status=REVOKED
    so the audit trail survives, while delete removes the record entirely.
    """
    result = await session.execute(
        select(InviteToken).where(InviteToken.id == token_id)  # type: ignore[arg-type]  # SQLAlchemy column comparison; stubs incomplete
    )
    record = result.scalar_one_or_none()
    if record is None:
        raise InviteNotFoundError(f"Invite token with ID {token_id} not found")
    await _audit_invite(session, record, "invite.delete", actor_user_id, ip_address)
    await session.delete(record)
    await session.flush()


async def resend_invite(
    token_id: int,
    session: AsyncSession,
    *,
    actor_user_id: int | None = None,
    ip_address: str | None = None,
) -> None:
    """Generate a fresh token for an existing invite and resend the email."""
    result = await session.execute(
        select(InviteToken).where(InviteToken.id == token_id)  # type: ignore[arg-type]  # SQLAlchemy column comparison; stubs incomplete
    )
    record = result.scalar_one_or_none()
    if record is None:
        raise InviteNotFoundError(f"Invite token with ID {token_id} not found")
    if record.status == InviteTokenStatus.USED:
        raise InviteAlreadyRevokedError(
            f"Invite {token_id} has already been used and cannot be resent"
        )

    new_raw, new_hash, new_expires_at = await generate_invite_token()
    record.token_hash = new_hash
    record.expires_at = new_expires_at
    record.status = InviteTokenStatus.PENDING
    await session.flush()
    # A fresh credential went out; this records who sent it and when.
    await _audit_invite(session, record, "invite.resend", actor_user_id, ip_address)

    registration_url = f"{settings.frontend_base_url}/register?token={new_raw}"
    await _send_invite_email(session, record.email, registration_url)
