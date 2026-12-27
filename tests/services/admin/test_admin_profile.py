"""Service tests for an admin's own details (name and phone)."""

import pytest
from pydantic import ValidationError
from sqlalchemy import select

from rs_shared.core.infrastructure.transactions import transactional
from rs_shared.models import AdminProfile, AuditLog, User
from rs_shared.schemas import AdminProfileUpdate
from rs_shared.services.admin.admin_profile import (
    get_admin_profile,
    update_admin_profile,
)


async def _save(session, admin: User, **fields):
    async with transactional(session):
        return await update_admin_profile(
            session, admin, AdminProfileUpdate(**fields), client_ip="10.0.0.1"
        )


async def _audit(session) -> list[AuditLog]:
    return list((await session.execute(select(AuditLog))).scalars())


async def test_reads_empty_before_the_first_save(session, admin_user: User):
    read = await get_admin_profile(session, admin_user)
    assert read.email == admin_user.email
    assert read.full_name is None and read.phone is None


async def test_first_save_creates_the_row(session, admin_user: User):
    read = await _save(
        session, admin_user, full_name="  דנה לוי ", phone="050-123-4567"
    )

    assert read.full_name == "דנה לוי"
    assert read.phone == "050-123-4567"
    row = await session.get(AdminProfile, admin_user.id)
    assert row is not None and row.full_name == "דנה לוי"


async def test_a_field_left_out_keeps_its_value(session, admin_user: User):
    await _save(session, admin_user, full_name="דנה לוי", phone="0501234567")

    read = await _save(session, admin_user, phone="0527654321")

    assert read.full_name == "דנה לוי"
    assert read.phone == "0527654321"


async def test_null_or_blank_clears_a_field(session, admin_user: User):
    await _save(session, admin_user, full_name="דנה לוי", phone="0501234567")

    read = await _save(session, admin_user, full_name="   ", phone=None)

    assert read.full_name is None and read.phone is None


async def test_audit_names_the_changed_fields_never_their_values(
    session, admin_user: User
):
    await _save(session, admin_user, full_name="דנה לוי", phone="0501234567")
    await _save(session, admin_user, full_name="דנה לוי", phone="0527654321")

    rows = await _audit(session)
    assert [(r.action, r.detail) for r in rows] == [
        ("admin_profile.update", "fields=full_name,phone"),
        ("admin_profile.update", "fields=phone"),
    ]
    assert all(r.target_id == admin_user.id for r in rows)
    assert all("דנה" not in (r.detail or "") for r in rows)


async def test_saving_the_same_values_writes_nothing(session, admin_user: User):
    await _save(session, admin_user, full_name="דנה לוי")
    await _save(session, admin_user, full_name="דנה לוי")
    await _save(session, admin_user)

    assert len(await _audit(session)) == 1


@pytest.mark.parametrize(
    "fields",
    [
        {"phone": "03-1234567"},  # a landline: admins give a mobile
        {"phone": "+972 50 123 4567"},
        {"phone": "050-abc-4567"},
        {"full_name": "ד"},
        {"full_name": "א" * 101},
    ],
)
def test_invalid_values_are_refused(fields):
    with pytest.raises(ValidationError):
        AdminProfileUpdate(**fields)
