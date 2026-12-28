"""Candidate GDPR data export.

1. ``POST /api/candidate/me/export`` enqueues ``build_data_export_task`` and
   returns 202 (429 while an unused, unexpired ``DataExportRequest`` exists:
   the row IS the rate limit).
2. The task builds a ZIP, uploads it, mints a ``DataExportRequest`` with a
   hashed token and queues the download email in the same transaction, so the
   guard can never outlive the link. ``lock_user_export`` serialises creation.
3. ``GET /api/candidate/me/export/{token}`` verifies the token is unused and
   unexpired, streams the ZIP and marks ``used=True``.

Expired / used rows and their ZIPs are swept by
``admin.maintenance.purge_expired_data_export_zips`` in the nightly cleanup.
"""

from __future__ import annotations

import io
import json
import logging
import secrets
import zipfile
from datetime import datetime, timedelta, timezone
from typing import Any

from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from rs_shared.core.infrastructure.security import hash_token
from rs_shared.core.infrastructure.storage_helpers import delete_file_best_effort
from rs_shared.core.infrastructure.transactions import defer_on_rollback
from rs_shared.core.services.storage import StorageProvider
from rs_shared.models import (
    Application,
    AuditLog,
    CandidateProfile,
    DataExportRequest,
    User,
)
from rs_shared.services.candidate.export_payload import (
    build_export_readme,
    serialize_export,
)
from rs_shared.services.utils.audit import record_audit_event

logger = logging.getLogger(__name__)

# 24h TTL on the signed download link.
DATA_EXPORT_TTL_HOURS = 24

# Audit actions the candidate may see in their own export (those whose actor
# is the candidate). Actions that don't exist yet are harmless: 0 rows.
CANDIDATE_VISIBLE_AUDIT_ACTIONS = (
    "candidate_register_requested",
    "candidate_resend_activation_requested",
    "candidate_activated",
    "candidate_register_via_apply",
    "password_changed",
    "password_reset",
    "account_deletion_requested",
    "account_deleted",
)


async def _gather_candidate_data(
    user_id: int,
    session: AsyncSession,
) -> tuple[User, CandidateProfile | None, list[Application], list[AuditLog]]:
    """One pass to read everything the export touches.

    Returns ``(user, profile, applications, audit_entries)``. The profile may
    be ``None`` if the candidate hasn't activated yet (defensive: callable from
    a worker, so it must not crash on that path).
    """
    user_row = await session.execute(
        select(User).where(User.id == user_id)  # pyright: ignore[reportArgumentType]
    )
    user = user_row.scalar_one()

    profile_row = await session.execute(
        select(CandidateProfile)
        .options(selectinload(CandidateProfile.user))
        .where(CandidateProfile.user_id == user_id)  # type: ignore[arg-type]  # SQLAlchemy column comparison; stubs incomplete
    )
    profile = profile_row.scalar_one_or_none()

    apps: list[Application] = []
    if profile is not None and profile.id is not None:
        apps_row = await session.execute(
            select(Application)
            .options(selectinload(Application.job))  # the export's job_title
            .where(Application.candidate_id == profile.id)  # pyright: ignore[reportArgumentType]
            .order_by(Application.created_at.desc())
        )
        apps = list(apps_row.scalars().all())

    audit_row = await session.execute(
        select(AuditLog)
        .where(  # pyright: ignore[reportArgumentType]
            AuditLog.actor_user_id == user_id,
            AuditLog.action.in_(CANDIDATE_VISIBLE_AUDIT_ACTIONS),
        )
        .order_by(AuditLog.created_at.desc())
    )
    audit_entries = list(audit_row.scalars().all())

    return user, profile, apps, audit_entries


async def _build_zip_bytes(
    payload: dict[str, Any],
    applications: list[Application],
    storage: StorageProvider,
) -> bytes:
    """Assemble the ZIP in memory.

    ``data.json`` and its Hebrew ``README.txt`` at the top, then one
    ``resumes/<filename>`` per application that has a resume snapshot.
    Best-effort on individual resume fetches — a storage outage on one
    resume shouldn't deny the whole export.
    """
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, mode="w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("data.json", json.dumps(payload, ensure_ascii=False, indent=2))
        zf.writestr("README.txt", build_export_readme())

        for app in applications:
            if not app.resume_path:
                continue
            try:
                body = await storage.download_file(app.resume_path)
            except Exception:
                logger.exception(
                    "data_export_resume_fetch_failed",
                    extra={"resume_path": app.resume_path},
                )
                continue
            # Storage key is e.g. "resumes/abc123.pdf"; keep just the basename
            # so the archive's resumes/ subfolder is flat.
            arcname = (
                f"resumes/application_{app.id}_{app.resume_path.rsplit('/', 1)[-1]}"
            )
            zf.writestr(arcname, body)

    return buf.getvalue()


async def build_and_persist_export(
    user_id: int,
    session: AsyncSession,
    storage: StorageProvider,
) -> tuple[str, str]:
    """Run the full assemble → upload → persist sequence inside one session.

    Returns ``(raw_token, candidate_email)`` so the calling task can enqueue
    the notification email after commit. The candidate sees the raw token
    only in the email URL; the DB stores ``hash_token(raw_token)``.
    """
    user, profile, applications, audit_entries = await _gather_candidate_data(
        user_id, session
    )
    payload = serialize_export(user, profile, applications, audit_entries)
    zip_bytes = await _build_zip_bytes(payload, applications, storage)

    # `exports/<user_id>/<uuid>.zip` — namespaced by user so a future
    # cleanup job can prefix-list. `upload_file` ignores the basename we pass
    # in `file_name` and mints its own uuid4 key, so `download_path` MUST be
    # the key it actually returns — persisting our requested name instead
    # (as before) points the DB row at an object that was never written.
    storage_key = await storage.upload_file(
        file_content=zip_bytes,
        file_name=f"exports/{user_id}/{secrets.token_urlsafe(16)}.zip",
        content_type="application/zip",
    )
    # A full copy of the candidate's data: if the export row or its email
    # never commits, nothing would ever find (or expire) this file.
    defer_on_rollback(
        lambda: delete_file_best_effort(
            storage, storage_key, logger, context="export of a failed task"
        )
    )

    raw_token = secrets.token_urlsafe(32)
    record = DataExportRequest(
        token_hash=hash_token(raw_token),
        user_id=user_id,
        download_path=storage_key,
        expires_at=datetime.now(timezone.utc) + timedelta(hours=DATA_EXPORT_TTL_HOURS),
        used=False,
    )
    session.add(record)
    await session.flush()
    await _audit_export(session, "candidate.data_export_ready", user_id, profile)

    return raw_token, user.email


async def _audit_export(
    session: AsyncSession,
    action: str,
    user_id: int,
    profile: CandidateProfile | None,
    *,
    actor_user_id: int | None = None,
    ip_address: str | None = None,
) -> None:
    """On the candidate's timeline, or on the User once the profile is gone."""
    await record_audit_event(
        session,
        actor_user_id=actor_user_id,
        action=action,
        target_type="CandidateProfile" if profile is not None else "User",
        target_id=profile.id if profile is not None else user_id,  # pyright: ignore[reportArgumentType]
        ip_address=ip_address,
    )


async def mark_export_downloaded(
    record: DataExportRequest, session: AsyncSession, *, ip_address: str | None
) -> None:
    """Spend the single-use link and record the download, by its owner.

    No login on this route: the emailed token is the proof of who it is.
    """
    record.used = True
    profile = await session.scalar(
        select(CandidateProfile).where(CandidateProfile.user_id == record.user_id)  # pyright: ignore[reportArgumentType]
    )
    await _audit_export(
        session,
        "candidate.data_export_download",
        record.user_id,
        profile,
        actor_user_id=record.user_id,
        ip_address=ip_address,
    )


async def get_export_request_by_token_hash(
    token_hash: str, session: AsyncSession
) -> DataExportRequest | None:
    """Look up a ``DataExportRequest`` row by its hashed download token."""
    result = await session.execute(
        select(DataExportRequest).where(  # pyright: ignore[reportArgumentType]
            DataExportRequest.token_hash == token_hash
        )
    )
    return result.scalar_one_or_none()


async def lock_user_export(session: AsyncSession, user_id: int) -> None:
    """Hold a per-user advisory lock until the transaction ends (#1212).

    Not a unique index: expired-but-unused rows linger until the nightly purge,
    so an index on ``used = false`` would refuse a legitimate re-request. Every
    path creating a ``DataExportRequest`` must take this, then re-check
    ``has_pending_export``, in the insert's transaction.
    """
    await session.execute(
        text("SELECT pg_advisory_xact_lock(hashtextextended(:key, 0))"),
        {"key": f"data_export:{user_id}"},
    )


async def has_pending_export(user_id: int, session: AsyncSession) -> bool:
    """Per-user rate limit: is there an unused, unexpired export?

    One per 24h. Never raises on several matches (pre-#1212 duplicates).
    """
    now = datetime.now(timezone.utc)
    result = await session.execute(
        select(DataExportRequest.id)  # pyright: ignore[reportArgumentType]
        .where(  # pyright: ignore[reportArgumentType]
            DataExportRequest.user_id == user_id,
            DataExportRequest.used == False,  # noqa: E712
            DataExportRequest.expires_at > now,
        )
        .limit(1)
    )
    return result.first() is not None
