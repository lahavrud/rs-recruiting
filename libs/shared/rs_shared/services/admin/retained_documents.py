"""Keep a deleted company's signed contract for 7 years, then purge it.

Deleting a company (admin delete, reject, orphan-profile delete) deletes the
company and everything it owns, except the signed service agreement: the
bookkeeping instructions (הוראות מס הכנסה (ניהול פנקסי חשבונות), s. 25)
require keeping business documents for years, and the owner decided
(2026-12-28) to keep it 7 years from the deletion.

Two steps, so a deletion that fails leaves nothing behind:

1. ``plan_contract_retention`` (before the company row is deleted) reads what
   must be kept from the profile. There is a contract once RS approved the
   company: the account is active, or the approval generated the PDF. A
   registration that was never approved has only the company's signature on
   an offer RS did not accept, so it is deleted as before.
2. ``retain_contract_documents`` (after the delete is flushed) copies each file
   to the ``retained/`` storage prefix through the storage abstraction, writes
   a ``retained_document`` row and an audit row per file, and deletes the
   originals only after the transaction commits. A failure while copying
   deletes the copies it made and propagates, so the deletion rolls back and
   the company keeps its files. Losing the contract is the failure this
   module exists to prevent, so a storage outage fails the deletion rather
   than proceeding without it.

``purge_expired_retained_documents`` is a sub-task of the nightly cleanup.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from rs_shared.core.infrastructure.storage_helpers import delete_file_best_effort
from rs_shared.core.infrastructure.transactions import defer_after_commit
from rs_shared.core.services.storage import StorageProvider, get_storage_provider
from rs_shared.enums import RetainedDocumentKind
from rs_shared.models import CompanyProfile, RetainedDocument
from rs_shared.services.utils.audit import record_audit_event

_logger = logging.getLogger(__name__)

RETENTION_YEARS = 7
# Rows the nightly purge handles per run; the rest wait for the next night.
_PURGE_BATCH = 200
# Storage name (the provider swaps the stem for a fresh uuid, keeping the
# folder and suffix) and content type of each kind's retained copy.
_COPY_SPEC: dict[RetainedDocumentKind, tuple[str, str]] = {
    RetainedDocumentKind.CONTRACT_PDF: (
        "retained/contracts/contract.pdf",
        "application/pdf",
    ),
    RetainedDocumentKind.AGREEMENT_SIGNATURE: (
        "retained/signatures/signature.png",
        "image/png",
    ),
}


@dataclass(frozen=True)
class ContractRetention:
    """What to keep of one company, read from its profile before deletion."""

    company_profile_id: int
    company_name: str
    company_registration_number: str | None
    signer_name: str | None
    signed_at: datetime | None
    signer_ip: str | None
    terms_version: str | None
    files: tuple[tuple[RetainedDocumentKind, str], ...]

    @property
    def original_keys(self) -> frozenset[str]:
        """The company's own storage keys that the retention takes over."""
        return frozenset(key for _, key in self.files)


def plan_contract_retention(
    company_profile: CompanyProfile, *, approved: bool
) -> ContractRetention | None:
    """What must survive this company's deletion, or None if nothing must.

    ``approved``: the company's account is active. A profile whose approval
    generated the contract PDF counts as approved too (approved, then the
    link expired and the admin rejected it).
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
    signer = " ".join(
        part for part in (cp.contact_first_name, cp.contact_last_name) if part
    )
    return ContractRetention(
        company_profile_id=cp.id,  # pyright: ignore[reportArgumentType]
        company_name=cp.name or "",
        company_registration_number=cp.company_id or None,
        signer_name=signer or None,
        signed_at=cp.agreement_signed_at,
        signer_ip=cp.acceptance_ip,
        terms_version=cp.terms_version,
        files=files,
    )


def years_after(moment: datetime, years: int) -> datetime:
    """The same calendar moment ``years`` later; 29 February becomes the 28th."""
    try:
        return moment.replace(year=moment.year + years)
    except ValueError:
        return moment.replace(year=moment.year + years, day=28)


async def _copy(storage: StorageProvider, kind: RetainedDocumentKind, key: str) -> str:
    name, content_type = _COPY_SPEC[kind]
    data = await storage.download_file(key)
    return await storage.upload_file(data, name, content_type)


async def retain_contract_documents(
    session: AsyncSession,
    plan: ContractRetention,
    *,
    actor_user_id: int | None = None,
    ip_address: str | None = None,
) -> list[RetainedDocument]:
    """Copy the plan's files to ``retained/`` and record them. See the module doc.

    Call inside the deletion's ``transactional()`` block, after the company
    row's delete is flushed, so a failure in the deletion itself can't leave
    retained copies without a company deletion behind them.
    """
    storage = get_storage_provider()
    now = datetime.now(timezone.utc)
    retain_until = years_after(now, RETENTION_YEARS)
    copies: list[str] = []
    rows: list[RetainedDocument] = []
    try:
        for kind, key in plan.files:
            new_key = await _copy(storage, kind, key)
            copies.append(new_key)
            row = RetainedDocument(
                kind=kind,
                storage_key=new_key,
                deleted_company_id=plan.company_profile_id,
                company_name=plan.company_name,
                company_registration_number=plan.company_registration_number,
                signer_name=plan.signer_name,
                signed_at=plan.signed_at,
                signer_ip=plan.signer_ip,
                terms_version=plan.terms_version,
                retain_until=retain_until,
                created_at=now,
            )
            session.add(row)
            rows.append(row)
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
                    f"retain_until={retain_until.date().isoformat()}"
                ),
                ip_address=ip_address,
            )
    except Exception:
        for new_key in copies:
            await delete_file_best_effort(
                storage, new_key, _logger, "retained copy of a failed company deletion"
            )
        raise

    for _, key in plan.files:
        # After commit: if the deletion rolls back, the company still
        # points at its originals.
        defer_after_commit(
            lambda key=key: delete_file_best_effort(
                storage, key, _logger, "original of a retained contract file"
            )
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
