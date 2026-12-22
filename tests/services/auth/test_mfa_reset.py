"""Tests for the break-glass MFA reset (scripts/reset_mfa.py's service)."""

import asyncio
from datetime import datetime, timedelta, timezone
from unittest.mock import AsyncMock, patch

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from rs_shared.core.infrastructure.security import hash_token
from rs_shared.core.infrastructure.transactions import transactional
from rs_shared.models import (
    AuditLog,
    EmailOutbox,
    MfaChallenge,
    MfaRecoveryCode,
    RefreshToken,
    User,
    UserMfa,
)
from rs_shared.services.auth.mfa_reset import reset_user_mfa
from tests.conftest import (
    TestSessionLocal,
    assert_session_lock_first,
    recorded_sql,
    rotation_in_flight,
    wait_for_lock_waiter,
)


async def test_reset_wipes_mfa_and_sessions_and_audits(
    session: AsyncSession, admin_user: User
):
    now = datetime.now(timezone.utc)
    session.add_all(
        [
            UserMfa(user_id=admin_user.id, secret_encrypted="ct", enabled_at=now),
            MfaRecoveryCode(user_id=admin_user.id, code_hash="a" * 64),
            MfaChallenge(
                token_hash="b" * 64,
                user_id=admin_user.id,
                expires_at=now + timedelta(minutes=5),
            ),
            RefreshToken(
                token_hash="c" * 64,
                user_id=admin_user.id,
                expires_at=now + timedelta(days=1),
            ),
        ]
    )
    await session.commit()

    with patch(
        "rs_shared.services.auth.mfa_reset.clear_all_login_failures",
        new_callable=AsyncMock,
    ) as clear_throttle:
        async with transactional(session):
            assert await reset_user_mfa(
                session, " Admin@Test.com ", reason="lost phone", operator="lahav"
            )

    clear_throttle.assert_awaited_once_with(admin_user.email)
    for model in (UserMfa, MfaRecoveryCode, MfaChallenge, RefreshToken):
        assert (await session.execute(select(model))).first() is None
    audit = (await session.execute(select(AuditLog))).scalar_one()
    assert audit.action == "mfa_reset_break_glass"
    assert audit.target_id == admin_user.id and (
        audit.detail == "operator=lahav; reason=lost phone"
    )
    email = (await session.execute(select(EmailOutbox))).scalar_one()
    assert email.to_addrs == [admin_user.email] and "אופס" in email.subject


async def test_reset_unknown_email_changes_nothing(session: AsyncSession):
    assert not await reset_user_mfa(
        session, "nobody@example.com", reason="x", operator="y"
    )
    assert (await session.execute(select(AuditLog))).first() is None
    assert (await session.execute(select(EmailOutbox))).first() is None


async def _admin_with_verified_session(session: AsyncSession, admin: User) -> None:
    now = datetime.now(timezone.utc)
    session.add_all(
        [
            UserMfa(user_id=admin.id, secret_encrypted="ct", enabled_at=now),
            RefreshToken(
                token_hash=hash_token("raw-admin"),
                user_id=admin.id,
                expires_at=now + timedelta(days=1),
                mfa_verified=True,
            ),
        ]
    )
    await session.commit()


async def _reset(email: str) -> None:
    # The reset queues a notice email; its post-commit send isn't what these
    # tests are about, so it doesn't run.
    with patch(
        "rs_shared.core.tasks.enqueue_send_outbox_email_task", new_callable=AsyncMock
    ):
        async with TestSessionLocal() as s:
            async with transactional(s):
                await reset_user_mfa(s, email, reason="lost phone", operator="lahav")


@patch(
    "rs_shared.services.auth.mfa_reset.clear_all_login_failures", new_callable=AsyncMock
)
async def test_reset_removes_a_rotation_in_flight(
    _clear, session: AsyncSession, admin_user: User
):
    """#1252: a session rotating while the reset runs must not survive it."""
    await _admin_with_verified_session(session, admin_user)
    async with rotation_in_flight("raw-admin"):
        task = asyncio.create_task(_reset(admin_user.email))
        await wait_for_lock_waiter()
    await asyncio.wait_for(task, 5)
    async with TestSessionLocal() as fresh:
        assert (await fresh.execute(select(RefreshToken))).first() is None


@patch(
    "rs_shared.services.auth.mfa_reset.clear_all_login_failures", new_callable=AsyncMock
)
async def test_reset_takes_the_session_lock_first(
    _clear, session: AsyncSession, admin_user: User
):
    await _admin_with_verified_session(session, admin_user)
    with recorded_sql() as sql:
        await _reset(admin_user.email)
    assert_session_lock_first(sql, "FOR NO KEY UPDATE")
