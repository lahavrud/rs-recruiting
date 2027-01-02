"""Tests for nightly data-hygiene helpers (services/admin/maintenance.py)."""

from __future__ import annotations

import secrets
from datetime import datetime, timedelta, timezone
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from rs_shared.core.infrastructure.security import hash_token
from rs_shared.enums import EmailStatus, UserRole
from rs_shared.models import (
    AccountDeletionToken,
    ActivationToken,
    CandidateProfile,
    DataExportRequest,
    EmailOutbox,
    LoginThrottle,
    MfaChallenge,
    User,
    UserMfa,
)
from rs_shared.services.admin.maintenance import (
    _UNACTIVATED_USER_RETENTION_DAYS,
    purge_expired_account_deletion_tokens,
    purge_expired_activation_tokens,
    purge_expired_data_export_zips,
    purge_expired_email_outbox,
    purge_expired_login_throttle,
    purge_stale_mfa_rows,
    purge_unactivated_candidate_users,
    redact_expired_email_outbox,
)
from rs_shared.services.auth.candidate_registration import (
    _CANDIDATE_ACTIVATION_TTL_HOURS,
)
from tests.conftest import TestSessionLocal

_NOW = datetime.now(timezone.utc)


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


async def _make_candidate_user(
    session: AsyncSession,
    *,
    email: str = "test@example.com",
    is_active: bool = False,
    created_at: datetime | None = None,
    role: UserRole = UserRole.CANDIDATE,
) -> User:
    user = User(
        email=email,
        hashed_password="hashed",
        role=role,
        is_active=is_active,
        created_at=created_at or _NOW,
    )
    session.add(user)
    await session.flush()
    return user


async def _make_activation_token(
    session: AsyncSession,
    user: User,
    *,
    used: bool = False,
    expires_at: datetime | None = None,
) -> ActivationToken:
    token = ActivationToken(
        token_hash=hash_token(secrets.token_urlsafe(32)),
        user_id=user.id,
        expires_at=expires_at or (_NOW + timedelta(hours=48)),
        used=used,
    )
    session.add(token)
    await session.flush()
    return token


async def _make_profile(
    session: AsyncSession,
    *,
    email: str = "cand@example.com",
    user: User | None = None,
) -> CandidateProfile:
    profile = CandidateProfile(
        full_name="Test Candidate",
        email=email,
        user_id=user.id if user else None,
    )
    session.add(profile)
    await session.flush()
    return profile


async def _make_data_export(
    session: AsyncSession,
    *,
    user_id: int,
    used: bool = False,
    expires_at: datetime | None = None,
    created_at: datetime | None = None,
) -> DataExportRequest:
    row = DataExportRequest(
        token_hash=hash_token(secrets.token_urlsafe(32)),
        user_id=user_id,
        download_path="exports/1/test.zip",
        expires_at=expires_at or (_NOW + timedelta(hours=24)),
        used=used,
        created_at=created_at or _NOW,
    )
    session.add(row)
    await session.flush()
    return row


async def _make_deletion_token(
    session: AsyncSession,
    *,
    profile: CandidateProfile,
    used: bool = False,
    expires_at: datetime | None = None,
) -> AccountDeletionToken:
    token = AccountDeletionToken(
        token_hash=hash_token(secrets.token_urlsafe(32)),
        candidate_profile_id=profile.id,
        expires_at=expires_at or (_NOW + timedelta(hours=24)),
        used=used,
    )
    session.add(token)
    await session.flush()
    return token


# ---------------------------------------------------------------------------
# purge_unactivated_candidate_users
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_purge_unactivated_deletes_old_inactive_candidate(session):
    user = await _make_candidate_user(
        session,
        email="old@test.com",
        is_active=False,
        created_at=_NOW - timedelta(days=8),
    )
    user_id = user.id

    count = await purge_unactivated_candidate_users(session)

    assert count == 1
    assert await session.get(User, user_id) is None


@pytest.mark.asyncio
async def test_purge_unactivated_preserves_recent_inactive_candidate(session):
    user = await _make_candidate_user(
        session,
        email="recent@test.com",
        is_active=False,
        created_at=_NOW - timedelta(days=6),
    )
    count = await purge_unactivated_candidate_users(session)

    assert count == 0
    assert await session.get(User, user.id) is not None


@pytest.mark.asyncio
async def test_purge_unactivated_preserves_user_with_valid_pending_token(session):
    user = await _make_candidate_user(
        session,
        email="has_token@test.com",
        is_active=False,
        created_at=_NOW - timedelta(days=10),
    )
    await _make_activation_token(
        session,
        user,
        used=False,
        expires_at=_NOW + timedelta(hours=24),
    )

    count = await purge_unactivated_candidate_users(session)

    assert count == 0
    assert await session.get(User, user.id) is not None


@pytest.mark.asyncio
async def test_purge_unactivated_deletes_user_with_only_used_or_expired_token(session):
    user = await _make_candidate_user(
        session,
        email="stale_token@test.com",
        is_active=False,
        created_at=_NOW - timedelta(days=10),
    )
    # used token
    await _make_activation_token(
        session,
        user,
        used=True,
        expires_at=_NOW - timedelta(hours=1),
    )
    user_id = user.id

    count = await purge_unactivated_candidate_users(session)

    assert count == 1
    assert await session.get(User, user_id) is None


@pytest.mark.asyncio
async def test_purge_unactivated_registration_link_is_dead_by_the_window(session):
    """The link minted at registration expires long before the purge window,
    so a candidate who never clicked is still purged on day 8. With a TTL at
    or past the window, that link would exempt them until it expired."""
    ttl = timedelta(hours=_CANDIDATE_ACTIVATION_TTL_HOURS)
    window = timedelta(days=_UNACTIVATED_USER_RETENTION_DAYS)
    assert ttl < window

    registered = _NOW - window - timedelta(minutes=1)
    user = await _make_candidate_user(
        session, email="never_clicked@test.com", created_at=registered
    )
    await _make_activation_token(session, user, expires_at=registered + ttl)
    user_id = user.id

    count = await purge_unactivated_candidate_users(session)

    assert count == 1
    assert await session.get(User, user_id) is None


@pytest.mark.asyncio
async def test_purge_unactivated_spares_a_fresh_resend_link(session):
    """A resend just before the purge mints a full-TTL link, and a valid link
    keeps the user until it expires."""
    user = await _make_candidate_user(
        session, email="resent@test.com", created_at=_NOW - timedelta(days=8)
    )
    resent = _NOW - timedelta(hours=1)
    await _make_activation_token(
        session,
        user,
        expires_at=resent + timedelta(hours=_CANDIDATE_ACTIVATION_TTL_HOURS),
    )

    count = await purge_unactivated_candidate_users(session)

    assert count == 0
    assert await session.get(User, user.id) is not None


@pytest.mark.asyncio
async def test_purge_unactivated_preserves_active_candidate(session):
    user = await _make_candidate_user(
        session,
        email="active@test.com",
        is_active=True,
        created_at=_NOW - timedelta(days=10),
    )
    count = await purge_unactivated_candidate_users(session)

    assert count == 0
    assert await session.get(User, user.id) is not None


@pytest.mark.asyncio
async def test_purge_unactivated_preserves_non_candidate_role(session):
    user = await _make_candidate_user(
        session,
        email="admin@test.com",
        is_active=False,
        created_at=_NOW - timedelta(days=10),
        role=UserRole.ADMIN,
    )
    count = await purge_unactivated_candidate_users(session)

    assert count == 0
    assert await session.get(User, user.id) is not None


@pytest.mark.asyncio
async def test_purge_unactivated_sets_profile_user_id_to_null(session):
    """Deleting a pending User leaves its CandidateProfile as an anonymous lead."""
    user = await _make_candidate_user(
        session,
        email="linked@test.com",
        is_active=False,
        created_at=_NOW - timedelta(days=10),
    )
    profile = await _make_profile(session, email="linked_p@test.com", user=user)
    profile_id = profile.id

    await purge_unactivated_candidate_users(session)
    await session.flush()

    # The FK SET NULL cascade fires in the database, so the identity-mapped
    # object still holds the stale user_id until it is expired.
    session.expire(profile)

    # Profile survives; user_id is NULLed by the FK SET NULL cascade.
    refreshed = await session.get(CandidateProfile, profile_id)
    assert refreshed is not None
    assert refreshed.user_id is None


# ---------------------------------------------------------------------------
# purge_expired_data_export_zips
# ---------------------------------------------------------------------------


def _mock_storage(fail: bool = False):
    storage = MagicMock()
    if fail:
        storage.delete_file = AsyncMock(side_effect=Exception("S3 error"))
    else:
        storage.delete_file = AsyncMock(return_value=True)
    return storage


@pytest.mark.asyncio
async def test_purge_export_zips_deletes_expired_row(session):
    async with TestSessionLocal() as s2:
        user = await _make_candidate_user(s2, email="exp@test.com", is_active=True)
        row = await _make_data_export(
            s2, user_id=user.id, expires_at=_NOW - timedelta(hours=1)
        )
        row_id = row.id
        await s2.commit()

    mock_storage = _mock_storage()
    with patch(
        "rs_shared.services.admin.maintenance.get_storage_provider",
        return_value=mock_storage,
    ):
        async with TestSessionLocal() as s3:
            count = await purge_expired_data_export_zips(s3)
            await s3.commit()

    assert count == 1
    async with TestSessionLocal() as s4:
        assert await s4.get(DataExportRequest, row_id) is None
    mock_storage.delete_file.assert_awaited_once_with("exports/1/test.zip")


@pytest.mark.asyncio
async def test_purge_export_zips_deletes_used_old_row(session):
    cutoff = _NOW - timedelta(hours=25)
    async with TestSessionLocal() as s2:
        user = await _make_candidate_user(s2, email="used@test.com", is_active=True)
        row = await _make_data_export(
            s2,
            user_id=user.id,
            used=True,
            created_at=cutoff,
            expires_at=cutoff + timedelta(hours=24),
        )
        row_id = row.id
        await s2.commit()

    mock_storage = _mock_storage()
    with patch(
        "rs_shared.services.admin.maintenance.get_storage_provider",
        return_value=mock_storage,
    ):
        async with TestSessionLocal() as s3:
            count = await purge_expired_data_export_zips(s3)
            await s3.commit()

    assert count == 1
    async with TestSessionLocal() as s4:
        assert await s4.get(DataExportRequest, row_id) is None


@pytest.mark.asyncio
async def test_purge_export_zips_preserves_active_row(session):
    async with TestSessionLocal() as s2:
        user = await _make_candidate_user(
            s2, email="active_exp@test.com", is_active=True
        )
        row = await _make_data_export(
            s2, user_id=user.id, used=False, expires_at=_NOW + timedelta(hours=20)
        )
        row_id = row.id
        await s2.commit()

    mock_storage = _mock_storage()
    with patch(
        "rs_shared.services.admin.maintenance.get_storage_provider",
        return_value=mock_storage,
    ):
        async with TestSessionLocal() as s3:
            count = await purge_expired_data_export_zips(s3)
            await s3.commit()

    assert count == 0
    async with TestSessionLocal() as s4:
        assert await s4.get(DataExportRequest, row_id) is not None


@pytest.mark.asyncio
async def test_purge_export_zips_preserves_row_on_storage_failure(session):
    """Storage failure is best-effort: row is preserved rather than orphaned."""
    async with TestSessionLocal() as s2:
        user = await _make_candidate_user(s2, email="fail@test.com", is_active=True)
        row = await _make_data_export(
            s2, user_id=user.id, expires_at=_NOW - timedelta(hours=1)
        )
        row_id = row.id
        await s2.commit()

    mock_storage = _mock_storage(fail=True)
    with patch(
        "rs_shared.services.admin.maintenance.get_storage_provider",
        return_value=mock_storage,
    ):
        async with TestSessionLocal() as s3:
            count = await purge_expired_data_export_zips(s3)
            await s3.commit()

    assert count == 0
    async with TestSessionLocal() as s4:
        assert await s4.get(DataExportRequest, row_id) is not None


@pytest.mark.asyncio
async def test_purge_export_zips_keeps_row_when_delete_is_refused(session, caplog):
    """A refused delete returns False instead of raising: the ZIP is still in
    storage, so the row stays (the next run retries) and a warning is logged."""
    async with TestSessionLocal() as s2:
        user = await _make_candidate_user(s2, email="refused@test.com", is_active=True)
        row = await _make_data_export(
            s2, user_id=user.id, expires_at=_NOW - timedelta(hours=1)
        )
        row_id = row.id
        await s2.commit()

    mock_storage = _mock_storage()
    mock_storage.delete_file = AsyncMock(return_value=False)
    with (
        patch(
            "rs_shared.services.admin.maintenance.get_storage_provider",
            return_value=mock_storage,
        ),
        caplog.at_level("WARNING", logger="rs_shared.services.admin.maintenance"),
    ):
        async with TestSessionLocal() as s3:
            count = await purge_expired_data_export_zips(s3)
            await s3.commit()

    assert count == 0
    mock_storage.delete_file.assert_awaited_once_with("exports/1/test.zip")
    async with TestSessionLocal() as s4:
        assert await s4.get(DataExportRequest, row_id) is not None
    assert any("export_zip_delete_refused" in r.getMessage() for r in caplog.records)


# ---------------------------------------------------------------------------
# purge_expired_account_deletion_tokens
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_purge_deletion_tokens_deletes_expired(session):
    profile = await _make_profile(session, email="del_exp@test.com")
    token = await _make_deletion_token(
        session, profile=profile, expires_at=_NOW - timedelta(hours=1)
    )
    token_id = token.id

    count = await purge_expired_account_deletion_tokens(session)

    assert count == 1
    assert await session.get(AccountDeletionToken, token_id) is None


@pytest.mark.asyncio
async def test_purge_deletion_tokens_deletes_used(session):
    profile = await _make_profile(session, email="del_used@test.com")
    token = await _make_deletion_token(
        session,
        profile=profile,
        used=True,
        expires_at=_NOW + timedelta(hours=20),
    )
    token_id = token.id

    count = await purge_expired_account_deletion_tokens(session)

    assert count == 1
    assert await session.get(AccountDeletionToken, token_id) is None


@pytest.mark.asyncio
async def test_purge_deletion_tokens_preserves_active(session):
    profile = await _make_profile(session, email="del_active@test.com")
    token = await _make_deletion_token(
        session,
        profile=profile,
        used=False,
        expires_at=_NOW + timedelta(hours=20),
    )
    token_id = token.id

    count = await purge_expired_account_deletion_tokens(session)

    assert count == 0
    assert await session.get(AccountDeletionToken, token_id) is not None


# ---------------------------------------------------------------------------
# purge_expired_activation_tokens
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_purge_activation_tokens_deletes_old_expired(session):
    user = await _make_candidate_user(session, email="old_act@test.com", is_active=True)
    token = await _make_activation_token(
        session,
        user,
        used=False,
        expires_at=_NOW - timedelta(days=31),
    )
    token_id = token.id

    count = await purge_expired_activation_tokens(session)

    assert count == 1
    assert await session.get(ActivationToken, token_id) is None


@pytest.mark.asyncio
async def test_purge_activation_tokens_preserves_recently_expired(session):
    """Tokens expired within the 30-day grace window are retained."""
    user = await _make_candidate_user(
        session, email="recent_exp@test.com", is_active=True
    )
    token = await _make_activation_token(
        session,
        user,
        used=False,
        expires_at=_NOW - timedelta(days=15),
    )
    token_id = token.id

    count = await purge_expired_activation_tokens(session)

    assert count == 0
    assert await session.get(ActivationToken, token_id) is not None


@pytest.mark.asyncio
async def test_purge_activation_tokens_deletes_old_used(session):
    user = await _make_candidate_user(
        session, email="old_used@test.com", is_active=True
    )
    token = await _make_activation_token(
        session,
        user,
        used=True,
        expires_at=_NOW - timedelta(days=31),
    )
    token_id = token.id

    count = await purge_expired_activation_tokens(session)

    assert count == 1
    assert await session.get(ActivationToken, token_id) is None


# ---------------------------------------------------------------------------
# email_outbox retention (#1079)
# ---------------------------------------------------------------------------


async def _make_outbox_row(
    session: AsyncSession, *, status: EmailStatus, age_days: int
) -> EmailOutbox:
    created = _NOW - timedelta(days=age_days)
    row = EmailOutbox(
        to_addrs=["candidate@example.com"],
        subject="עדכון בנוגע למועמדותך למשרת Backend Developer",
        body="Hi Dana, about your application...",
        html_body="<p>Hi Dana</p>",
        attachments=[["contract.pdf", "SGVsbG8=", "application/pdf"]],
        headers={"List-Unsubscribe": "<https://example.com/u?token=x>"},
        status=status,
        last_error="smtp: 550 candidate@example.com"
        if status == EmailStatus.FAILED
        else None,
        provider_message_id="ses-123" if status == EmailStatus.SENT else None,
        created_at=created,
        updated_at=created,
    )
    session.add(row)
    await session.flush()
    return row


async def _reload(session: AsyncSession, row_id: int) -> EmailOutbox | None:
    session.expunge_all()
    return await session.get(EmailOutbox, row_id)


@pytest.mark.parametrize(
    "status", [EmailStatus.SENT, EmailStatus.FAILED, EmailStatus.SUPPRESSED]
)
async def test_redact_outbox_clears_content_of_old_terminal_rows(session, status):
    row = await _make_outbox_row(session, status=status, age_days=31)
    row_id, created, updated = row.id, row.created_at, row.updated_at

    assert await redact_expired_email_outbox(session) == 1

    got = await _reload(session, row_id)
    assert got is not None
    assert (got.subject, got.body) == ("", "")
    assert got.html_body is None and got.attachments is None
    assert got.headers is None
    assert got.last_error is None
    # The delivery record survives, and the sweeper's clock is untouched.
    assert got.to_addrs == ["candidate@example.com"]
    assert got.status == status
    assert (got.created_at, got.updated_at) == (created, updated)


async def test_redact_outbox_preserves_recent_rows(session):
    row = await _make_outbox_row(session, status=EmailStatus.SENT, age_days=29)

    assert await redact_expired_email_outbox(session) == 0
    got = await _reload(session, row.id)
    assert got is not None and got.body.startswith("Hi Dana")


@pytest.mark.parametrize("status", [EmailStatus.PENDING, EmailStatus.SENDING])
async def test_redact_outbox_never_touches_in_flight_rows(session, status):
    row = await _make_outbox_row(session, status=status, age_days=365)

    assert await redact_expired_email_outbox(session) == 0
    got = await _reload(session, row.id)
    assert got is not None and got.body.startswith("Hi Dana")


async def test_redact_outbox_is_idempotent(session):
    await _make_outbox_row(session, status=EmailStatus.SENT, age_days=40)

    assert await redact_expired_email_outbox(session) == 1
    assert await redact_expired_email_outbox(session) == 0


@pytest.mark.parametrize(
    "status", [EmailStatus.SENT, EmailStatus.FAILED, EmailStatus.SUPPRESSED]
)
async def test_purge_outbox_deletes_old_terminal_rows(session, status):
    row = await _make_outbox_row(session, status=status, age_days=91)

    assert await purge_expired_email_outbox(session) == 1
    assert await _reload(session, row.id) is None


async def test_purge_outbox_preserves_rows_inside_window(session):
    row = await _make_outbox_row(session, status=EmailStatus.SENT, age_days=89)

    assert await purge_expired_email_outbox(session) == 0
    assert await _reload(session, row.id) is not None


@pytest.mark.parametrize("status", [EmailStatus.PENDING, EmailStatus.SENDING])
async def test_purge_outbox_never_deletes_in_flight_rows(session, status):
    row = await _make_outbox_row(session, status=status, age_days=365)

    assert await purge_expired_email_outbox(session) == 0
    assert await _reload(session, row.id) is not None


# ── purge_expired_login_throttle ─────────────────────────────────────────────


async def _throttle_row(
    session, ip: str, last_failure_ago: timedelta, blocked_for=None
):
    now = datetime.now(timezone.utc)
    session.add(
        LoginThrottle(
            email_hash="f" * 64,
            client_ip=ip,
            failures=3,
            last_failure_at=now - last_failure_ago,
            blocked_until=(now + blocked_for) if blocked_for else None,
        )
    )
    await session.flush()


@pytest.mark.asyncio
async def test_purge_login_throttle_removes_only_stale_rows(session):
    await _throttle_row(session, "203.0.113.1", timedelta(hours=25))
    await _throttle_row(session, "203.0.113.2", timedelta(hours=1))
    await _throttle_row(
        session, "203.0.113.3", timedelta(hours=25), blocked_for=timedelta(minutes=5)
    )

    assert await purge_expired_login_throttle(session) == 1
    remaining = {
        r.client_ip for r in (await session.execute(select(LoginThrottle))).scalars()
    }
    assert remaining == {"203.0.113.2", "203.0.113.3"}


# ── purge_stale_mfa_rows ─────────────────────────────────────────────


@pytest.mark.asyncio
async def test_purge_mfa_challenges_removes_only_expired(session, admin_user):
    now = datetime.now(timezone.utc)
    for token_hash, expires_at in (
        ("d" * 64, now - timedelta(seconds=1)),
        ("e" * 64, now + timedelta(minutes=4)),
    ):
        session.add(
            MfaChallenge(
                token_hash=token_hash, user_id=admin_user.id, expires_at=expires_at
            )
        )
    await session.flush()

    assert await purge_stale_mfa_rows(session) == 1
    remaining = [
        c.token_hash for c in (await session.execute(select(MfaChallenge))).scalars()
    ]
    assert remaining == ["e" * 64]


@pytest.mark.asyncio
async def test_purge_mfa_removes_only_stale_pending_enrolments(
    session, admin_user, company_user, approved_company_user
):
    """Old unconfirmed enrolment goes; a fresh one and an enabled one stay."""
    now = datetime.now(timezone.utc)
    old = now - timedelta(days=8)
    for user, created_at, enabled_at in (
        (admin_user, old, None),
        (company_user, now - timedelta(days=1), None),
        (approved_company_user, old, old),
    ):
        session.add(
            UserMfa(
                user_id=user.id,
                secret_encrypted="ct",
                created_at=created_at,
                enabled_at=enabled_at,
            )
        )
    await session.flush()

    assert await purge_stale_mfa_rows(session) == 1
    kept = {m.user_id for m in (await session.execute(select(UserMfa))).scalars()}
    assert kept == {company_user.id, approved_company_user.id}
