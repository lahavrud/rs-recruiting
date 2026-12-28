"""Keep a deleted company's signed contract until 7 years after its tax year.

Deleting a company (admin delete, reject, orphan-profile delete) deletes the
company and everything it owns, except the signed service agreement: the
bookkeeping instructions (הוראות מס הכנסה (ניהול פנקסי חשבונות), s. 25)
require keeping business documents for 7 years from the end of the tax year
they relate to. The owner decided (2026-12-28) to keep the contract; the
architect set the clock (2026-12-28): until 31 December, Israel time, of the
deletion's year plus 7.

The files stay where they are. The deletion only records their existing
storage keys in ``retained_document`` (one row per file, with an audit row)
and leaves them out of the files it deletes; the nightly purge is the only
thing that deletes them. Nothing is copied, so a deletion can't fail on
storage, and no file can end up with no row pointing at it.

1. ``plan_contract_retention`` (before the company row is deleted) reads what
   to keep from the profile. There is a contract once RS approved the
   company (``company_was_approved``). A registration that was never approved
   has only the company's signature on an offer RS did not accept, so it is
   deleted as before.
2. ``retain_contract_documents`` (in the same transaction) writes the rows.

``purge_expired_retained_documents`` is a sub-task of the nightly cleanup.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from datetime import datetime, timezone
from zoneinfo import ZoneInfo

from sqlalchemy import exists, select
from sqlalchemy.ext.asyncio import AsyncSession

from rs_shared.core.services.storage import get_storage_provider
from rs_shared.enums import RetainedDocumentKind
from rs_shared.models import AuditLog, CompanyProfile, RetainedDocument
from rs_shared.services.utils.audit import record_audit_event

_logger = logging.getLogger(__name__)

RETENTION_YEARS = 7
# The Israeli tax year is the calendar year, in Israel's time zone.
_TAX_YEAR_TZ = ZoneInfo("Asia/Jerusalem")
# Rows the nightly purge handles per run; the rest wait for the next night.
_PURGE_BATCH = 200


@dataclass(frozen=True)
class ContractRetention:
    """What to keep of one company, read from its profile before deletion."""

    company_profile_id: int
    company_name: str
    company_registration_number: str | None
    contact_name: str | None
    signed_at: datetime | None
    signer_ip: str | None
    terms_version: str | None
    files: tuple[tuple[RetainedDocumentKind, str], ...]

    @property
    def keys(self) -> frozenset[str]:
        """The storage keys the retention keeps; the deletion must not delete them."""
        return frozenset(key for _, key in self.files)


async def company_was_approved(
    session: AsyncSession, company_profile: CompanyProfile, *, active: bool
) -> bool:
    """Whether RS approved this company, so a contract exists.

    An active account was approved. So was one whose approval generated the
    PDF, or that has a ``company.approve`` audit row: approved, then the link
    expired (the nightly purge deletes the token) or the PDF step failed
    (it is best-effort). The audit log is never purged.
    """
    if active or company_profile.contract_pdf_url:
        return True
    return bool(
        await session.scalar(
            select(
                exists().where(
                    AuditLog.action == "company.approve",  # pyright: ignore[reportArgumentType]
                    AuditLog.target_type == "CompanyProfile",  # pyright: ignore[reportArgumentType]
                    AuditLog.target_id == company_profile.id,  # pyright: ignore[reportArgumentType]
                )
            )
        )
    )


def plan_contract_retention(
    company_profile: CompanyProfile, *, approved: bool
) -> ContractRetention | None:
    """What must survive this company's deletion, or None if nothing must.

    An approved company keeps whatever it has of the contract PDF and the
    signature. A generated PDF always counts as approval.
    """
    cp = company_profile
    if not (approved or cp.contract_pdf_url):
        return None
    files = tuple(
        (kind, key)
        for kind, key in (
            (RetainedDocumentKind.CONTRACT_PDF, cp.contract_pdf_url),
            (RetainedDocumentKind.AGREEMENT_SIGNATURE, cp.agreement_signature_url),
        )
        if key
    )
    if not files:
        return None
    contact = " ".join(
        part for part in (cp.contact_first_name, cp.contact_last_name) if part
    )
    return ContractRetention(
        company_profile_id=cp.id,  # pyright: ignore[reportArgumentType]
        company_name=cp.name or "",
        company_registration_number=cp.company_id or None,
        contact_name=contact or None,
        signed_at=cp.agreement_signed_at,
        signer_ip=cp.acceptance_ip,
        terms_version=cp.terms_version,
        files=files,
    )


def retain_until_for(deleted_at: datetime) -> datetime:
    """The end of the deletion's tax year plus 7 years, in UTC.

    31 December, 23:59:59 Israel time, of the year the deletion falls in
    (Israel time) plus ``RETENTION_YEARS``.
    """
    year = deleted_at.astimezone(_TAX_YEAR_TZ).year + RETENTION_YEARS
    end = datetime(year, 12, 31, 23, 59, 59, tzinfo=_TAX_YEAR_TZ)
    return end.astimezone(timezone.utc)


async def retain_contract_documents(
    session: AsyncSession,
    plan: ContractRetention,
    *,
    actor_user_id: int | None = None,
    ip_address: str | None = None,
) -> list[RetainedDocument]:
    """Record the plan's files in ``retained_document``, with an audit row each.

    Call inside the deletion's ``transactional()`` block. Storage is not
    touched: a file that is already missing still gets its row (the purge
    treats a missing file as deleted).
    """
    now = datetime.now(timezone.utc)
    retain_until = retain_until_for(now)
    rows = [
        RetainedDocument(
            kind=kind,
            storage_key=key,
            deleted_company_id=plan.company_profile_id,
            company_name=plan.company_name,
            company_registration_number=plan.company_registration_number,
            contact_name=plan.contact_name,
            signed_at=plan.signed_at,
            signer_ip=plan.signer_ip,
            terms_version=plan.terms_version,
            retain_until=retain_until,
            created_at=now,
        )
        for kind, key in plan.files
    ]
    session.add_all(rows)
    await session.flush()
    for row in rows:
        await record_audit_event(
            session,
            actor_user_id=actor_user_id,
            action="company.contract_retained",
            target_type="RetainedDocument",
            target_id=row.id,  # pyright: ignore[reportArgumentType]
            detail=(
                f"kind={RetainedDocumentKind(row.kind).value} "
                f"company_profile_id={plan.company_profile_id} "
                f"retain_until={retain_until.isoformat()}"
            ),
            ip_address=ip_address,
        )
    return rows


async def purge_expired_retained_documents(session: AsyncSession) -> int:
    """Delete retained files past ``retain_until``: the file, then its row.

    Safe on an SQS redelivery or two runs at once: the rows are locked
    ``SKIP LOCKED``, so each is handled by one run, and deleting a file that
    is already gone succeeds, so a row whose file went in a run that then
    failed to commit is deleted by the next. A file storage refuses to delete
    keeps its row (and the file stays findable) until a later night succeeds.

    Returns how many rows were deleted.
    """
    now = datetime.now(timezone.utc)
    rows = list(
        (
            await session.execute(
                select(RetainedDocument)
                .where(RetainedDocument.retain_until < now)  # pyright: ignore[reportArgumentType]
                .order_by(RetainedDocument.id)  # pyright: ignore[reportArgumentType]
                .limit(_PURGE_BATCH)
                .with_for_update(skip_locked=True)
            )
        )
        .scalars()
        .all()
    )
    storage = get_storage_provider()
    purged = 0
    for row in rows:
        try:
            deleted = await storage.delete_file(row.storage_key)
        except Exception:
            _logger.exception(
                "cleanup.retained_document_storage_error id=%s — keeping row", row.id
            )
            continue
        if deleted is False:
            _logger.warning(
                "cleanup.retained_document_not_deleted id=%s — keeping row "
                "(check IAM permissions)",
                row.id,
            )
            continue
        await session.delete(row)
        await record_audit_event(
            session,
            actor_user_id=None,
            action="retained_document.purge",
            target_type="RetainedDocument",
            target_id=row.id,  # pyright: ignore[reportArgumentType]
            detail=f"kind={RetainedDocumentKind(row.kind).value}",
        )
        purged += 1
    if purged:
        _logger.info("purge_expired_retained_documents: removed %d rows", purged)
    return purged
