"""Model tests for AdminProfile (an admin's name and phone)."""

from sqlalchemy import delete, select

from rs_shared.models import AdminProfile, User


async def test_admin_profile_fields_are_optional(session, admin_user: User):
    session.add(AdminProfile(user_id=admin_user.id))
    await session.commit()

    row = await session.get(AdminProfile, admin_user.id)
    assert row is not None
    assert row.full_name is None and row.phone is None
    assert row.created_at is not None and row.updated_at is not None


async def test_deleting_the_user_deletes_the_profile(session, admin_user: User):
    session.add(AdminProfile(user_id=admin_user.id, full_name="דנה לוי"))
    await session.commit()

    await session.execute(delete(User).where(User.id == admin_user.id))  # pyright: ignore[reportArgumentType]
    await session.commit()

    assert (await session.execute(select(AdminProfile))).first() is None


def test_table_name_matches_migration():
    """Kept in step with alembic 181d577a29ac (create_all builds dev/test)."""
    assert AdminProfile.__table__.name == "admin_profile"  # type: ignore[attr-defined]
