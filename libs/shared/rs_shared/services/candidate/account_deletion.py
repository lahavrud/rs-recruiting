"""Candidate GDPR account deletion.

Two-step flow:

1. ``request_account_deletion(email, session, ...)`` — finds the candidate
   profile by email, rate-limits (3 requests per 24h per profile), mints an
   ``AccountDeletionToken``, and defers a confirmation email.  Always returns
   silently (email-enumeration protection).

2. ``confirm_deletion(raw_token, session, storage)`` — atomically tombstones
   the candidate: NULLs PII fields, sets ``deleted_at``, scrubs application
   resume snapshots, best-effort deletes the resume from storage, then
   hard-deletes the linked ``User`` row (FK CASCADE cleans up sessions/tokens;
   FK SET NULL clears ``CandidateProfile.user_id``).
"""

from __future__ import annotations

import logging
import secrets
from datetime import datetime, timedelta, timezone

from sqlalchemy import func, select, text, update
from sqlalchemy.ext.asyncio import AsyncSession

from rs_shared.core.infrastructure.config import settings
from rs_shared.core.infrastructure.security import hash_token
from rs_shared.core.services.storage import StorageProvider
from rs_shared.core.tasks import queue_email
from rs_shared.models import AccountDeletionToken, Application, CandidateProfile, User
from rs_shared.services.exceptions import InvalidAccountDeletionTokenError
from rs_shared.services.utils.application_notes import delete_notes_for_candidate
from rs_shared.services.utils.audit import record_audit_event
from rs_shared.services.utils.candidate_profiles import (
    find_candidate_by_email,
    find_case_variants,
    lock_candidate_profile,
    scrub_candidate_pii,
)
from rs_shared.services.utils.resume_upload import (
    candidate_resume_keys,
    discard_resume_files,
)
from rs_shared.templates.email import build_account_deletion_confirmation_html

logger = logging.getLogger(__name__)

_TOKEN_TTL = timedelta(hours=24)


_RATE_LIMIT_WINDOW = timedelta(hours=24)
_RATE_LIMIT_MAX = 3


async def _rate_limit_ok(profile_id: int, session: AsyncSession) -> bool:
    window_start = datetime.now(timezone.utc) - _RATE_LIMIT_WINDOW
    result = await session.execute(
        select(func.count())
        .select_from(AccountDeletionToken)
        .where(
            AccountDeletionToken.candidate_profile_id == profile_id,  # type: ignore[arg-type]
            AccountDeletionToken.created_at > window_start,
        )
    )
    return result.scalar_one() < _RATE_LIMIT_MAX


async def request_account_deletion(
    email: str,
    session: AsyncSession,
    *,
    ip_address: str | None = None,
) -> None:
    """Initiate account deletion for the candidate identified by *email*.

    Silent on unknown emails and already-deleted profiles (email-enumeration
    and idempotency). The caller always observes the same 202 response.
    """
    cleaned = email.lower().strip()
    if not cleaned:
        return

    profile = await find_candidate_by_email(cleaned, session)
    if profile is None or profile.id is None or profile.deleted_at is not None:
        return

    # Serialize concurrent requests for the same profile so that the rate-limit
    # count check and the token insert are effectively atomic. The lock is
    # transaction-scoped and released automatically on commit/rollback.
    await session.execute(
        text("SELECT pg_advisory_xact_lock(:key)").bindparams(key=profile.id)
    )

    if not await _rate_limit_ok(profile.id, session):
        logger.info(
            "account_deletion_request_rate_limited",
            extra={"profile_id": profile.id},
        )
        return

    raw_token = secrets.token_urlsafe(32)
    token_record = AccountDeletionToken(
        token_hash=hash_token(raw_token),
        candidate_profile_id=profile.id,
        expires_at=datetime.now(timezone.utc) + _TOKEN_TTL,
        used=False,
    )
    session.add(token_record)

    await record_audit_event(
        session,
        actor_user_id=profile.user_id,
        action="account_deletion_requested",
        target_type="CandidateProfile",
        target_id=profile.id,
        ip_address=ip_address,
    )

    confirm_url = (
        f"{settings.frontend_base_url}/candidate/delete-account?token={raw_token}"
    )
    plain = (
        "קיבלנו בקשה למחיקת חשבונכם ב-RS Recruiting.\n"
        f"לאישור המחיקה לחצו על הקישור (תקף ל-24 שעות):\n{confirm_url}\n\n"
        "אם לא ביקשתם למחוק את החשבון — התעלמו מהמייל הזה."
    )
    await queue_email(
        session,
        to=profile.email,
        subject="בקשה למחיקת החשבון שלכם — יש לאשר",
        body=plain,
        html_body=build_account_deletion_confirmation_html(confirm_url=confirm_url),
    )


async def _load_active_deletion_token(
    raw_token: str, session: AsyncSession, *, lock: bool = True
) -> AccountDeletionToken:
    """Load a deletion token only if it is still usable (not used, not expired).

    ``lock=False`` is the unlocked pre-check ``confirm_deletion`` runs before it
    takes the profile locks; it re-loads the token locked afterwards.
    """
    query = select(AccountDeletionToken).where(
        AccountDeletionToken.token_hash  # pyright: ignore[reportArgumentType]
        == hash_token(raw_token)
    )
    if lock:
        # ``populate_existing``: the unlocked pre-check already put the token in
        # the identity map; without it the locked read keeps the stale
        # ``used``/``expires_at`` and never sees a concurrent consume.
        query = query.with_for_update().execution_options(populate_existing=True)
    result = await session.execute(query)
    record = result.scalar_one_or_none()
    if record is None or record.used:
        logger.warning(
            "account_deletion_token_invalid", extra={"reason": "not_found_or_used"}
        )
        raise InvalidAccountDeletionTokenError()
    if record.expires_at.replace(tzinfo=timezone.utc) < datetime.now(timezone.utc):
        logger.warning("account_deletion_token_invalid", extra={"reason": "expired"})
        raise InvalidAccountDeletionTokenError()
    return record


async def check_deletion_token(raw_token: str, session: AsyncSession) -> None:
    """Validate a deletion token without consuming it.

    Raises ``InvalidAccountDeletionTokenError`` if invalid, expired, or used.
    Used by the frontend to gate the confirmation page on a usable link.
    """
    await _load_active_deletion_token(raw_token, session)


async def confirm_deletion(
    raw_token: str,
    session: AsyncSession,
    *,
    storage: StorageProvider,
    ip_address: str | None = None,
) -> None:
    """Atomically tombstone the candidate identified by *raw_token*.

    Steps (all within one transaction):
    1. Validate and consume the deletion token.
    2. NULL ``Application.resume_path`` for all candidate applications.
    3. After commit, best-effort: delete every CV file the candidate held
       (the profile's and each application's) that no other row uses.
    4. Scrub all PII fields on ``CandidateProfile``; set ``deleted_at``.
    5. Hard-delete the linked ``User`` row (FK CASCADE sweeps sessions/tokens;
       FK SET NULL clears ``CandidateProfile.user_id``).
    6. Write an ``account_deleted`` audit event.

    Steps 2-6 run for the token's profile and for every live profile whose
    address differs from it only by case, each audited on its own, in id
    order so that two confirms always touch the rows in the same order.

    Raises ``InvalidAccountDeletionTokenError`` if the token is unusable.
    """
    # Lock order: the profiles (in id order), then the token. The retention
    # purge locks a profile and then deletes it, which cascades to its token;
    # a confirm that held the token first and then waited for the profile
    # deadlocked with it. So the token is read unlocked here, and locked and
    # validated again only once every profile it will erase is held.
    token = await _load_active_deletion_token(raw_token, session, lock=False)
    profile = await session.get(CandidateProfile, token.candidate_profile_id)
    if profile is None:
        # FK CASCADE should have removed the token too; treat as success.
        return

    # A request for an address deletes everything held under it: older data
    # can hold a case variant of it (a guest profile in the typed case beside
    # the account's lowercase one), with its own applications. Looked up
    # before the scrub rewrites the address.
    variants = [
        p
        for p in await find_case_variants(profile.email, session)
        if p.id != profile.id
    ]
    targets: list[CandidateProfile] = []
    own_gone = False
    for target in sorted([profile, *variants], key=lambda p: p.id or 0):
        # ``populate_existing`` re-reads each under its lock, so a profile the
        # admin erased or the purge deleted meanwhile is seen as such.
        locked = await lock_candidate_profile(session, profile_id=target.id)
        if target.id == profile.id and locked is None:
            own_gone = True
        if locked is not None and locked.deleted_at is None:
            targets.append(locked)
    if not own_gone:
        # Re-read under the locks. When the purge deleted the token's own
        # profile, its token went with it: nothing to consume.
        token = await _load_active_deletion_token(raw_token, session)
        token.used = True

    if not targets:
        # Nothing live left under the address (purged or already erased).
        logger.info(
            "account_deletion_confirm_noop_nothing_live",
            extra={"profile_id": profile.id, "own_gone": own_gone},
        )
        return

    # Every live locked profile is erased, even when the token's own profile
    # is gone: a case variant the purge kept must not survive a confirm that
    # reports success.
    for target in targets:
        await _tombstone(target, session, storage=storage, ip_address=ip_address)


async def _tombstone(
    profile: CandidateProfile,
    session: AsyncSession,
    *,
    storage: StorageProvider,
    ip_address: str | None,
) -> None:
    """Steps 2-6 of ``confirm_deletion`` for one profile, whose lock is held."""
    resume_keys = await candidate_resume_keys(profile.id, profile.resume_path, session)  # type: ignore[arg-type]  # model id is int | None pre-flush; always set once persisted
    # NULL application resume snapshots and notes (rows themselves are kept).
    await session.execute(
        update(Application)
        .where(Application.candidate_id == profile.id)  # pyright: ignore[reportArgumentType]
        .values(
            resume_path=None,
            resume_filename=None,
            resume_hash=None,
            admin_notes=None,
        )
    )
    # Admin notes are free-form personal data: erase them with the candidate.
    await delete_notes_for_candidate(session, profile.id)

    actor_user_id = profile.user_id

    # Tombstone: scrub all PII, mark the row as deleted.
    scrub_candidate_pii(profile)

    # Hard-delete the linked User.  FK SET NULL cascade sets profile.user_id to
    # NULL automatically; FK CASCADE cleans up RefreshToken, PasswordResetToken,
    # ActivationToken, DataExportRequest rows.
    if actor_user_id is not None:
        user = await session.get(User, actor_user_id)
        if user is not None:
            await session.delete(user)
            await session.flush()

    # Every CV file is deleted after commit (a rollback must not leave a row
    # pointing at a deleted file), best-effort, unless another row uses it.
    await discard_resume_files(
        resume_keys, storage, session, logger=logger, context="account deletion"
    )

    await record_audit_event(
        session,
        actor_user_id=None,  # user row is gone at this point
        action="account_deleted",
        target_type="CandidateProfile",
        target_id=profile.id,
        ip_address=ip_address,
    )

    logger.info("account_deleted", extra={"profile_id": profile.id})
