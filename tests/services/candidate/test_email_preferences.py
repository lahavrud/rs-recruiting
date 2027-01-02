"""Tests for the candidate's status-email opt-out (#1287)."""

from datetime import datetime, timezone

from sqlalchemy import select

from rs_shared.core.services.email_optout import unsubscribe_token
from rs_shared.models import AuditLog, CandidateProfile
from rs_shared.services.candidate.email_preferences import (
    set_status_emails,
    unsubscribe_by_token,
)


async def _profile(session, **kw) -> CandidateProfile:
    profile = CandidateProfile(full_name="Dana", email="dana@test.com", **kw)
    session.add(profile)
    await session.flush()
    return profile


async def _audit(session) -> list[tuple[str, str | None, int | None]]:
    rows = await session.execute(
        select(AuditLog.action, AuditLog.detail, AuditLog.actor_user_id).order_by(
            AuditLog.id  # pyright: ignore[reportArgumentType]
        )
    )
    return [tuple(r) for r in rows.all()]


# ---------------------------------------------------------------------------
# set_status_emails (the profile toggle)
# ---------------------------------------------------------------------------


async def test_turning_status_emails_off_and_on_is_audited(session):
    profile = await _profile(session)

    assert await set_status_emails(profile, False, session, ip_address="1.2.3.4")
    assert profile.status_emails_off_at is not None
    assert await set_status_emails(profile, True, session)
    assert profile.status_emails_off_at is None

    assert await _audit(session) == [
        ("candidate.status_emails_off", "via profile", None),
        ("candidate.status_emails_on", "via profile", None),
    ]


async def test_setting_the_state_it_already_has_changes_nothing(session):
    off_at = datetime(2026, 12, 1, tzinfo=timezone.utc)
    profile = await _profile(session, status_emails_off_at=off_at)

    assert not await set_status_emails(profile, False, session)
    assert profile.status_emails_off_at == off_at  # the first opt-out's time stays
    assert await _audit(session) == []


# ---------------------------------------------------------------------------
# unsubscribe_by_token (the link in the email)
# ---------------------------------------------------------------------------


async def test_the_link_opts_the_profile_out_without_a_login(session):
    profile = await _profile(session)  # an anonymous applicant: no user_id

    assert await unsubscribe_by_token(
        unsubscribe_token(profile.id), session, ip_address="1.2.3.4"
    )

    assert profile.status_emails_off_at is not None
    assert await _audit(session) == [("candidate.status_emails_off", "via link", None)]


async def test_the_link_is_idempotent(session):
    """Mail clients retry the one-click POST; the second one is a no-op."""
    profile = await _profile(session)
    token = unsubscribe_token(profile.id)

    assert await unsubscribe_by_token(token, session)
    first = profile.status_emails_off_at
    assert await unsubscribe_by_token(token, session)

    assert profile.status_emails_off_at == first
    assert len(await _audit(session)) == 1


async def test_a_forged_token_is_refused(session):
    profile = await _profile(session)

    assert not await unsubscribe_by_token(f"{profile.id}.forged", session)
    assert profile.status_emails_off_at is None


async def test_a_genuine_token_for_a_missing_profile_succeeds_quietly(session):
    """Same answer as for a live profile: the link says nothing about accounts."""
    assert await unsubscribe_by_token(unsubscribe_token(999_999), session)
    assert await _audit(session) == []


async def test_a_deleted_candidate_is_left_alone(session):
    profile = await _profile(session, deleted_at=datetime.now(timezone.utc))

    assert await unsubscribe_by_token(unsubscribe_token(profile.id), session)

    assert profile.status_emails_off_at is None
    assert await _audit(session) == []
