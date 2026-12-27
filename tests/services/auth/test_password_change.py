"""Service-level tests for the in-session password change (Sprint 11 / #608)."""

from datetime import datetime, timedelta, timezone

import pyotp
import pytest
from sqlalchemy.ext.asyncio import AsyncSession
from sqlmodel import select

from rs_shared.core.infrastructure.security import (
    encrypt_mfa_secret,
    get_password_hash,
    hash_token,
    is_password_valid,
)
from rs_shared.enums import UserRole
from rs_shared.models import AuditLog, MfaChallenge, RefreshToken, User, UserMfa
from rs_shared.services.auth._mfa_lockout import LOCK_FREE_FAILURES
from rs_shared.services.auth.password_change import change_user_password
from rs_shared.services.exceptions import (
    InvalidCredentialsError,
    InvalidMfaCodeError,
    MfaLockedError,
)


async def _make_user_with_tokens(
    session: AsyncSession,
    email: str = "pw@test.com",
) -> tuple[User, list[str]]:
    """Create a user + three valid refresh tokens. Returns (user, raw_tokens)."""
    user = User(
        email=email,
        hashed_password=get_password_hash("Original1!"),  # pragma: allowlist secret
        role=UserRole.CANDIDATE,
        is_active=True,
    )
    session.add(user)
    await session.flush()

    raws = []
    for i in range(3):
        raw = f"refresh-token-{email}-{i}"
        session.add(
            RefreshToken(
                token_hash=hash_token(raw),
                user_id=user.id,
                expires_at=datetime.now(timezone.utc) + timedelta(days=7),
            )
        )
        raws.append(raw)
    await session.flush()
    return user, raws


@pytest.mark.asyncio
async def test_change_password_with_correct_current_succeeds(session: AsyncSession):
    user, _ = await _make_user_with_tokens(session)
    await change_user_password(
        user,
        "Original1!",  # pragma: allowlist secret
        "FreshPass1!",  # pragma: allowlist secret
        current_refresh_token=None,
        session=session,
    )
    await session.commit()

    assert is_password_valid(
        "FreshPass1!",  # pragma: allowlist secret
        user.hashed_password,
    )


@pytest.mark.asyncio
async def test_change_password_with_wrong_current_raises(session: AsyncSession):
    user, _ = await _make_user_with_tokens(session, "wrong-current@test.com")
    with pytest.raises(InvalidCredentialsError):
        await change_user_password(
            user,
            "Wrong-Current1!",  # pragma: allowlist secret
            "Replacement1!",  # pragma: allowlist secret
            current_refresh_token=None,
            session=session,
        )


@pytest.mark.asyncio
async def test_change_password_revokes_only_other_refresh_tokens(
    session: AsyncSession,
):
    """The current session's refresh token survives; all others are deleted."""
    user, raws = await _make_user_with_tokens(session, "selective@test.com")
    current_raw = raws[1]  # arbitrary "current" session

    await change_user_password(
        user,
        "Original1!",  # pragma: allowlist secret
        "Rotated1!",  # pragma: allowlist secret
        current_refresh_token=current_raw,
        session=session,
    )
    await session.commit()

    remaining = (
        (
            await session.execute(
                select(RefreshToken).where(RefreshToken.user_id == user.id)  # type: ignore[arg-type]
            )
        )
        .scalars()
        .all()
    )
    # Only the current session's token row should remain.
    assert len(remaining) == 1
    assert remaining[0].token_hash == hash_token(current_raw)


@pytest.mark.asyncio
async def test_change_password_with_no_current_revokes_all(session: AsyncSession):
    """When no current token is supplied (e.g. mobile client), delete them all."""
    user, _ = await _make_user_with_tokens(session, "no-current@test.com")
    await change_user_password(
        user,
        "Original1!",  # pragma: allowlist secret
        "RotatedAll1!",  # pragma: allowlist secret
        current_refresh_token=None,
        session=session,
    )
    await session.commit()

    tokens = (
        (
            await session.execute(
                select(RefreshToken).where(RefreshToken.user_id == user.id)  # type: ignore[arg-type]
            )
        )
        .scalars()
        .all()
    )
    assert tokens == []


async def _locked_mfa_with_challenge(session: AsyncSession, user_id: int) -> None:
    session.add(
        UserMfa(
            user_id=user_id,
            secret_encrypted="ct",
            failed_attempts=6,
            locked_until=datetime.now(timezone.utc) + timedelta(minutes=10),
        )
    )
    session.add(
        MfaChallenge(
            token_hash=f"challenge-{user_id}",
            user_id=user_id,
            expires_at=datetime.now(timezone.utc) + timedelta(minutes=5),
        )
    )
    await session.commit()


async def _assert_mfa_lock_cleared(session: AsyncSession, user_id: int) -> None:
    session.expire_all()
    mfa = await session.get(UserMfa, user_id)
    assert mfa is not None and mfa.failed_attempts == 0 and mfa.locked_until is None
    assert (await session.execute(select(MfaChallenge))).first() is None


async def test_change_password_ends_mfa_lock_and_pending_challenges(
    session: AsyncSession,
):
    user, _ = await _make_user_with_tokens(session, "mfa-change@test.com")
    assert user.id is not None
    await _locked_mfa_with_challenge(session, user.id)

    await change_user_password(
        user,
        "Original1!",  # pragma: allowlist secret
        "RotatedMfa1!",  # pragma: allowlist secret
        current_refresh_token=None,
        session=session,
    )
    await session.commit()

    await _assert_mfa_lock_cleared(session, user.id)


# ── MFA users must also give a current authenticator code ───────────────────


async def _with_mfa(session: AsyncSession, user_id: int) -> str:
    """Turn MFA on for the user; returns the TOTP secret."""
    secret = pyotp.random_base32()
    session.add(
        UserMfa(
            user_id=user_id,
            secret_encrypted=encrypt_mfa_secret(secret),
            enabled_at=datetime.now(timezone.utc),
        )
    )
    await session.commit()
    return secret


def _wrong(secret: str) -> str:
    return "000000" if pyotp.TOTP(secret).now() != "000000" else "111111"


async def _change(
    session: AsyncSession,
    user: User,
    password: str = "Original1!",  # pragma: allowlist secret
    code: str | None = None,
) -> None:
    # A rollback after a refused change expires ``user``; load it again.
    await session.refresh(user)
    await change_user_password(
        user,
        password,
        "RotatedMfa1!",  # pragma: allowlist secret
        current_refresh_token=None,
        session=session,
        mfa_code=code,
    )
    await session.commit()


async def _failures(session: AsyncSession, user_id: int) -> int:
    """The stored count (a column query: never a stale identity-map object)."""
    return (
        await session.execute(
            select(UserMfa.failed_attempts).where(UserMfa.user_id == user_id)  # pyright: ignore[reportArgumentType]
        )
    ).scalar_one()


async def _password_hash(session: AsyncSession, user_id: int) -> str:
    return (
        await session.execute(
            select(User.hashed_password).where(User.id == user_id)  # pyright: ignore[reportArgumentType]
        )
    ).scalar_one()


async def test_mfa_user_changes_password_with_a_current_code(session: AsyncSession):
    user, _ = await _make_user_with_tokens(session, "mfa-ok@test.com")
    user_id = user.id
    assert user_id is not None
    secret = await _with_mfa(session, user_id)

    await _change(session, user, code=pyotp.TOTP(secret).now())

    assert is_password_valid(
        "RotatedMfa1!",  # pragma: allowlist secret
        await _password_hash(session, user_id),
    )


async def test_mfa_user_without_a_code_is_refused_and_not_counted(
    session: AsyncSession,
):
    user, _ = await _make_user_with_tokens(session, "mfa-none@test.com")
    user_id = user.id
    assert user_id is not None
    await _with_mfa(session, user_id)

    with pytest.raises(InvalidMfaCodeError, match="mfa_code_required"):
        await _change(session, user, code=None)
    await session.rollback()

    assert await _failures(session, user_id) == 0
    assert is_password_valid(
        "Original1!",  # pragma: allowlist secret
        await _password_hash(session, user_id),
    )


async def test_mfa_user_wrong_codes_count_toward_the_lock(session: AsyncSession):
    user, _ = await _make_user_with_tokens(session, "mfa-wrong@test.com")
    user_id = user.id
    assert user_id is not None
    secret = await _with_mfa(session, user_id)

    for _ in range(LOCK_FREE_FAILURES - 1):
        with pytest.raises(InvalidMfaCodeError):
            await _change(session, user, code=_wrong(secret))
        await session.rollback()
    with pytest.raises(MfaLockedError):
        await _change(session, user, code=_wrong(secret))
    await session.rollback()

    assert await _failures(session, user_id) == LOCK_FREE_FAILURES
    details = (await session.execute(select(AuditLog.detail))).scalars().all()  # pyright: ignore[reportArgumentType]
    assert f"consecutive={LOCK_FREE_FAILURES} context=password_change" in details
    # Locked: the right code is refused before the password is even checked.
    with pytest.raises(MfaLockedError):
        await _change(session, user, code=pyotp.TOTP(secret).now())


async def test_mfa_user_wrong_password_neither_counts_nor_burns_the_code(
    session: AsyncSession,
):
    user, _ = await _make_user_with_tokens(session, "mfa-pw@test.com")
    user_id = user.id
    assert user_id is not None
    secret = await _with_mfa(session, user_id)
    code = pyotp.TOTP(secret).now()

    with pytest.raises(InvalidCredentialsError):
        await _change(
            session,
            user,
            password="Wrong-Current1!",  # pragma: allowlist secret
            code=code,
        )
    await session.rollback()
    assert await _failures(session, user_id) == 0

    # The same code still works: the wrong password never claimed its step.
    await _change(session, user, code=code)


async def test_pending_enrolment_needs_no_code(session: AsyncSession):
    user, _ = await _make_user_with_tokens(session, "mfa-pending@test.com")
    assert user.id is not None
    session.add(UserMfa(user_id=user.id, secret_encrypted=encrypt_mfa_secret("A" * 32)))
    await session.commit()

    await _change(session, user, code=None)
