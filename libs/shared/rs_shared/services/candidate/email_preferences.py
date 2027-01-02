"""A candidate's email preferences: the status-update opt-out (#1287).

Two ways in, one flag (``CandidateProfile.status_emails_off_at``):

- ``set_status_emails``: the signed-in candidate's profile toggle, both ways.
- ``unsubscribe_by_token``: the signed link in a status email (the site's
  confirm page, or a mail client's RFC 8058 one-click POST). It needs no
  login, so it works for anonymous applicants too; they turn the emails back
  on by writing to support.

Both are idempotent: setting the state a profile already has changes nothing
and writes no audit row, so a repeated one-click POST (clients retry) or a
double submit is a no-op. The send-time filter is
``core/services/email_optout.split_opted_out``.
"""

from datetime import datetime, timezone

from sqlalchemy.ext.asyncio import AsyncSession

from rs_shared.core.services.email_optout import profile_id_from_token
from rs_shared.models import CandidateProfile
from rs_shared.services.utils.audit import record_audit_event

_AUDIT_OFF = "candidate.status_emails_off"
_AUDIT_ON = "candidate.status_emails_on"


async def set_status_emails(
    profile: CandidateProfile,
    enabled: bool,
    session: AsyncSession,
    *,
    actor_user_id: int | None = None,
    ip_address: str | None = None,
    via: str = "profile",
) -> bool:
    """Turn ``profile``'s status-update emails on or off. True if it changed.

    Call inside a ``transactional()`` block. ``via`` goes in the audit detail
    (``profile`` or ``link``) so the log says how the candidate opted out.
    """
    if enabled == (profile.status_emails_off_at is None):
        return False
    profile.status_emails_off_at = None if enabled else datetime.now(timezone.utc)
    await record_audit_event(
        session,
        actor_user_id=actor_user_id,
        action=_AUDIT_ON if enabled else _AUDIT_OFF,
        target_type="CandidateProfile",
        target_id=profile.id,  # pyright: ignore[reportArgumentType]
        detail=f"via {via}",
        ip_address=ip_address,
    )
    return True


async def unsubscribe_by_token(
    token: str, session: AsyncSession, *, ip_address: str | None = None
) -> bool:
    """Stop the status emails of the profile ``token`` was signed for.

    Returns False only when the token is not genuine. A genuine token for a
    profile that no longer exists, or was deleted (tombstoned), returns True
    and changes nothing: it gets no more email either way, and a different
    answer would tell a link holder whether the account still exists. Call
    inside a ``transactional()`` block.
    """
    profile_id = profile_id_from_token(token)
    if profile_id is None:
        return False
    profile = await session.get(CandidateProfile, profile_id)
    if profile is None or profile.deleted_at is not None:
        return True
    await set_status_emails(profile, False, session, ip_address=ip_address, via="link")
    return True
