"""An admin's own details: read and save their name and phone.

The row is written on the first save (an upsert), so admins that existed
before the table need no backfill. The audit row names the fields that
changed, never their values: a name and a phone are personal data, and audit
rows outlive them.
"""

from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from rs_shared.models import AdminProfile, User
from rs_shared.schemas import AdminProfileRead, AdminProfileUpdate
from rs_shared.services.utils.audit import record_audit_event

_FIELDS = ("full_name", "phone")


async def _row(session: AsyncSession, user_id: int) -> AdminProfile | None:
    return (
        await session.execute(
            select(AdminProfile).where(AdminProfile.user_id == user_id)  # pyright: ignore[reportArgumentType]
        )
    ).scalar_one_or_none()


def _read(admin: User, row: AdminProfile | None) -> AdminProfileRead:
    return AdminProfileRead(
        email=admin.email,
        full_name=row.full_name if row else None,
        phone=row.phone if row else None,
    )


async def get_admin_profile(session: AsyncSession, admin: User) -> AdminProfileRead:
    """The admin's email and details; empty fields when nothing was saved."""
    assert admin.id is not None
    return _read(admin, await _row(session, admin.id))


async def update_admin_profile(
    session: AsyncSession,
    admin: User,
    update: AdminProfileUpdate,
    *,
    client_ip: str | None = None,
) -> AdminProfileRead:
    """Save the fields sent in ``update`` (the caller owns the transaction).

    A field left out of the request keeps its value; null clears it. Saving
    values equal to the stored ones writes nothing and records no audit row.
    """
    assert admin.id is not None
    sent = {f: getattr(update, f) for f in _FIELDS if f in update.model_fields_set}
    current = await _row(session, admin.id)
    changed = sorted(
        f for f, v in sent.items() if v != (getattr(current, f) if current else None)
    )
    if not changed:
        return _read(admin, current)

    now = datetime.now(timezone.utc)
    values = {f: sent[f] for f in changed}
    await session.execute(
        pg_insert(AdminProfile)
        .values(user_id=admin.id, created_at=now, updated_at=now, **values)
        .on_conflict_do_update(
            index_elements=[AdminProfile.user_id],  # pyright: ignore[reportArgumentType]
            set_={**values, "updated_at": now},
        )
    )
    await record_audit_event(
        session,
        actor_user_id=admin.id,
        action="admin_profile.update",
        target_type="User",
        target_id=admin.id,
        detail=f"fields={','.join(changed)}",
        ip_address=client_ip,
    )
    if current is None:
        return _read(admin, await _row(session, admin.id))
    # The upsert bypassed the ORM: reload so the answer is what is stored.
    await session.refresh(current)
    return _read(admin, current)
