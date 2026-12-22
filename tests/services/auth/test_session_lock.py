"""Tests for services/auth/session_lock.py: the revoking side of the per-user
session lock (#1252). The races against a rotation are tested where each
revocation lives (test_sessions.py, test_password_*.py, test_mfa_reset.py,
test_session.py for the replay nuke)."""

from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import select

from rs_shared.core.infrastructure.security import get_password_hash, hash_token
from rs_shared.enums import UserRole
from rs_shared.models import RefreshToken, User
from rs_shared.services.auth.session_lock import (
    lock_user_sessions,
    revoke_user_sessions,
)
from tests.conftest import TestSessionLocal, recorded_sql


async def _user_with_tokens(*raws: str) -> int:
    async with TestSessionLocal() as s:
        user = User(
            email="lock@example.com",
            hashed_password=get_password_hash("password"),
            role=UserRole.CANDIDATE,
            is_active=True,
        )
        s.add(user)
        await s.flush()
        assert user.id is not None
        for raw in raws:
            s.add(
                RefreshToken(
                    token_hash=hash_token(raw),
                    user_id=user.id,
                    expires_at=datetime.now(timezone.utc) + timedelta(days=7),
                )
            )
        await s.commit()
        return user.id


async def _hashes(user_id: int) -> set[str]:
    async with TestSessionLocal() as s:
        rows = await s.execute(
            select(RefreshToken.token_hash).where(RefreshToken.user_id == user_id)  # pyright: ignore[reportArgumentType]
        )
        return set(rows.scalars())


@pytest.mark.asyncio
async def test_lock_is_no_key_update_on_the_user_row(test_db):
    user_id = await _user_with_tokens()
    async with TestSessionLocal() as s:
        with recorded_sql() as sql:
            await lock_user_sessions(s, user_id)
        await s.rollback()
    [stmt] = sql
    assert 'FROM "user"' in stmt and stmt.endswith(" FOR NO KEY UPDATE")


@pytest.mark.asyncio
async def test_revoke_deletes_all_and_counts(test_db):
    user_id = await _user_with_tokens("a", "b")
    async with TestSessionLocal() as s:
        assert await revoke_user_sessions(s, user_id) == 2
        await s.commit()
    assert await _hashes(user_id) == set()


@pytest.mark.asyncio
@pytest.mark.parametrize("keep", ["id", "hash"])
async def test_revoke_spares_only_the_named_session(test_db, keep):
    user_id = await _user_with_tokens("a", "b", "c")
    async with TestSessionLocal() as s:
        kept = (
            await s.execute(
                select(RefreshToken.id).where(
                    RefreshToken.token_hash == hash_token("a")  # pyright: ignore[reportArgumentType]
                )
            )
        ).scalar_one()
        kwargs = {"keep_id": kept} if keep == "id" else {"keep_hash": hash_token("a")}
        assert await revoke_user_sessions(s, user_id, **kwargs) == 2
        await s.commit()
    assert await _hashes(user_id) == {hash_token("a")}
