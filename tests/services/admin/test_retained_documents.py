"""Tests for keeping a deleted company's signed contract.

Source: ``services/admin/retained_documents.py``.

Storage is a real ``LocalStorageProvider`` under ``tmp_path``, so the tests see
which files exist, not which mock calls were made. Deletions run inside
``transactional()`` so the after-commit file deletes really run.
"""

from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import AsyncMock, patch
from zoneinfo import ZoneInfo

import pytest
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from rs_shared.core.infrastructure.transactions import transactional
from rs_shared.core.services.storage_local import LocalStorageProvider
from rs_shared.enums import RetainedDocumentKind, UserRole
from rs_shared.models import AuditLog, CompanyProfile, RetainedDocument, User
from rs_shared.services.admin.companies import delete_active_company, reject_company
from rs_shared.services.admin.company_profiles import delete_orphan_company_profile
from rs_shared.services.admin.retained_documents import (
    plan_contract_retention,
    purge_expired_retained_documents,
    retain_until_for,
)
from rs_shared.services.exceptions import CompanyNotFoundError
from rs_shared.services.utils.audit import record_audit_event

_PDF = b"%PDF-1.7 signed contract"
_PNG = b"\x89PNG signature"
_LOGO = b"\x89PNG logo"
_SIGNED_AT = datetime(2026, 3, 1, 9, 30, tzinfo=timezone.utc)
_IL = ZoneInfo("Asia/Jerusalem")


@pytest.fixture
def storage(tmp_path: Path):
    """One local store behind every module that deletes files."""
    provider = LocalStorageProvider(storage_path=str(tmp_path))
    with (
        patch(
            "rs_shared.services.admin.retained_documents.get_storage_provider",
            return_value=provider,
        ),
        patch(
            "rs_shared.services.admin.companies.get_storage_provider",
            return_value=provider,
        ),
    ):
        yield provider


def _exists(storage: LocalStorageProvider, key: str | None) -> bool:
    assert key is not None
    return (storage.storage_path / key).exists()


async def _company(
    session: AsyncSession,
    storage: LocalStorageProvider,
    *,
    active: bool,
    with_pdf: bool = True,
    email: str = "co@example.com",
) -> tuple[User, CompanyProfile]:
    user = User(
        email=email, hashed_password="x", role=UserRole.COMPANY, is_active=active
    )
    session.add(user)
    await session.flush()
    cp = CompanyProfile(
        user_id=user.id,
        name="חברה בע״מ",
        company_id="512345678",
        address="רח׳ הדוגמה 1",
        contact_email=email,
        contact_first_name="דנה",
        contact_last_name="לוי",
        contact_mobile_phone="0501234567",
        logo_url=await storage.upload_file(_LOGO, "logos/l.png"),
        agreement_signature_url=await storage.upload_file(_PNG, "signatures/s.png"),
        agreement_signed_at=_SIGNED_AT,
        contract_pdf_url=(
            await storage.upload_file(_PDF, "contracts/c.pdf") if with_pdf else None
        ),
        acceptance_ip="203.0.113.7",
        acceptance_user_agent="Mozilla/5.0",
        terms_version="2.1",
    )
    session.add(cp)
    await session.commit()
    return user, cp


async def _retained(session: AsyncSession) -> list[RetainedDocument]:
    session.expire_all()
    return list(
        (await session.execute(select(RetainedDocument).order_by(RetainedDocument.id)))  # pyright: ignore[reportArgumentType]
        .scalars()
        .all()
    )


async def _audits(session: AsyncSession, action: str) -> list[AuditLog]:
    return list(
        (
            await session.execute(
                select(AuditLog).where(AuditLog.action == action)  # pyright: ignore[reportArgumentType]
            )
        )
        .scalars()
        .all()
    )


# ── deletion keeps the contract ───────────────────────────────────────────────


@pytest.mark.asyncio
async def test_delete_active_company_keeps_contract_and_signature_in_place(
    session: AsyncSession, storage: LocalStorageProvider
):
    user, cp = await _company(session, storage, active=True)
    cp_id, pdf_key, sig_key, logo = (
        cp.id,
        cp.contract_pdf_url,
        cp.agreement_signature_url,
        cp.logo_url,
    )
    before = datetime.now(timezone.utc)

    async with transactional(session):
        await delete_active_company(
            user.id,  # pyright: ignore[reportArgumentType]
            session,
            actor_user_id=7,
            ip_address="198.51.100.1",
        )

    rows = await _retained(session)
    assert [(r.kind, r.storage_key) for r in rows] == [
        (RetainedDocumentKind.CONTRACT_PDF, pdf_key),
        (RetainedDocumentKind.AGREEMENT_SIGNATURE, sig_key),
    ]
    # Kept where they were, byte for byte; only the logo goes.
    assert await storage.download_file(pdf_key) == _PDF  # type: ignore[arg-type]
    assert await storage.download_file(sig_key) == _PNG  # type: ignore[arg-type]
    assert not _exists(storage, logo)
    assert not (storage.storage_path / "retained").exists()
    for row in rows:
        assert row.deleted_company_id == cp_id
        assert row.company_name == "חברה בע״מ"
        assert row.company_registration_number == "512345678"
        assert row.contact_name == "דנה לוי"
        assert row.signed_at == _SIGNED_AT
        assert row.signer_ip == "203.0.113.7"
        assert row.terms_version == "2.1"
        assert row.retain_until == retain_until_for(before)
    assert await session.get(CompanyProfile, cp_id) is None

    audits = await _audits(session, "company.contract_retained")
    assert sorted(a.target_id for a in audits) == sorted(r.id for r in rows)
    assert all(a.actor_user_id == 7 for a in audits)
    assert all(a.target_type == "RetainedDocument" for a in audits)
    assert all(a.ip_address == "198.51.100.1" for a in audits)
    assert all(f"company_profile_id={cp_id}" in (a.detail or "") for a in audits)


@pytest.mark.asyncio
async def test_active_company_without_pdf_keeps_its_signature(
    session: AsyncSession, storage: LocalStorageProvider
):
    """The approval's PDF generation is best-effort; the signature still proves it."""
    user, cp = await _company(session, storage, active=True, with_pdf=False)
    signature = cp.agreement_signature_url

    async with transactional(session):
        await delete_active_company(user.id, session)  # pyright: ignore[reportArgumentType]

    rows = await _retained(session)
    assert [(r.kind, r.storage_key) for r in rows] == [
        (RetainedDocumentKind.AGREEMENT_SIGNATURE, signature)
    ]
    assert _exists(storage, signature)


@pytest.mark.asyncio
async def test_approved_but_not_activated_without_pdf_keeps_its_signature(
    session: AsyncSession, storage: LocalStorageProvider
):
    """Approved (audited), PDF step failed, never activated: still a contract."""
    user, cp = await _company(session, storage, active=False, with_pdf=False)
    await record_audit_event(
        session,
        actor_user_id=1,
        action="company.approve",
        target_type="CompanyProfile",
        target_id=cp.id,  # pyright: ignore[reportArgumentType]
    )
    await session.commit()

    async with transactional(session):
        await delete_active_company(user.id, session)  # pyright: ignore[reportArgumentType]

    rows = await _retained(session)
    assert [r.kind for r in rows] == [RetainedDocumentKind.AGREEMENT_SIGNATURE]
    assert _exists(storage, rows[0].storage_key)


@pytest.mark.asyncio
async def test_never_approved_company_keeps_nothing(
    session: AsyncSession, storage: LocalStorageProvider
):
    user, cp = await _company(session, storage, active=False, with_pdf=False)
    keys = (cp.agreement_signature_url, cp.logo_url)

    async with transactional(session):
        await delete_active_company(user.id, session)  # pyright: ignore[reportArgumentType]

    assert await _retained(session) == []
    assert not any(_exists(storage, k) for k in keys)


@pytest.mark.asyncio
async def test_reject_after_an_expired_approval_keeps_the_contract(
    session: AsyncSession, storage: LocalStorageProvider
):
    """Approved (PDF generated), link expired, then rejected: a contract was sent."""
    user, cp = await _company(session, storage, active=False)
    kept = (cp.contract_pdf_url, cp.agreement_signature_url)
    logo = cp.logo_url

    async with transactional(session):
        await reject_company(user.id, session, actor_user_id=1)  # pyright: ignore[reportArgumentType]

    rows = await _retained(session)
    assert {r.kind for r in rows} == set(RetainedDocumentKind)
    assert all(_exists(storage, k) for k in kept)
    assert not _exists(storage, logo)


@pytest.mark.asyncio
async def test_reject_never_approved_keeps_nothing(
    session: AsyncSession, storage: LocalStorageProvider
):
    user, cp = await _company(session, storage, active=False, with_pdf=False)
    signature = cp.agreement_signature_url

    async with transactional(session):
        await reject_company(user.id, session)  # pyright: ignore[reportArgumentType]

    assert await _retained(session) == []
    assert not _exists(storage, signature)


@pytest.mark.asyncio
async def test_orphan_profile_with_a_contract_keeps_it(
    session: AsyncSession, storage: LocalStorageProvider
):
    cp = CompanyProfile(
        user_id=None,
        name="Orphan",
        company_id="512345679",
        address="x",
        contact_email="o@example.com",
        contact_first_name="a",
        contact_last_name="b",
        contact_mobile_phone="0501234567",
        contract_pdf_url=await storage.upload_file(_PDF, "contracts/c.pdf"),
    )
    session.add(cp)
    await session.commit()

    async with transactional(session):
        await delete_orphan_company_profile(cp.id, session)  # pyright: ignore[reportArgumentType]

    rows = await _retained(session)
    assert [r.kind for r in rows] == [RetainedDocumentKind.CONTRACT_PDF]


# ── failure and repetition ────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_a_missing_original_still_gets_its_row(
    session: AsyncSession, storage: LocalStorageProvider
):
    """Storage isn't read at deletion: a lost file can't block the deletion."""
    user, cp = await _company(session, storage, active=True)
    pdf_key = cp.contract_pdf_url
    await storage.delete_file(pdf_key)  # type: ignore[arg-type]

    async with transactional(session):
        await delete_active_company(user.id, session)  # pyright: ignore[reportArgumentType]

    assert pdf_key in [r.storage_key for r in await _retained(session)]


@pytest.mark.asyncio
async def test_rolled_back_deletion_deletes_no_file(
    session: AsyncSession, storage: LocalStorageProvider
):
    """The logo is deleted after commit, so a rollback leaves every file."""
    user, cp = await _company(session, storage, active=True)
    cp_id = cp.id
    keys = (cp.logo_url, cp.contract_pdf_url, cp.agreement_signature_url)

    with pytest.raises(RuntimeError, match="boom"):
        async with transactional(session):
            await delete_active_company(user.id, session)  # pyright: ignore[reportArgumentType]
            raise RuntimeError("boom")

    session.expire_all()
    assert await session.get(CompanyProfile, cp_id) is not None
    assert await _retained(session) == []
    assert all(_exists(storage, k) for k in keys)


@pytest.mark.asyncio
async def test_deleting_again_changes_nothing(
    session: AsyncSession, storage: LocalStorageProvider
):
    user, _ = await _company(session, storage, active=True)
    async with transactional(session):
        await delete_active_company(user.id, session)  # pyright: ignore[reportArgumentType]
    first = [(r.id, r.storage_key) for r in await _retained(session)]

    with pytest.raises(CompanyNotFoundError):
        async with transactional(session):
            await delete_active_company(user.id, session)  # pyright: ignore[reportArgumentType]

    assert [(r.id, r.storage_key) for r in await _retained(session)] == first


@pytest.mark.asyncio
async def test_re_registration_with_the_same_company_number_does_not_collide(
    session: AsyncSession, storage: LocalStorageProvider
):
    """The same ח.פ. deleted twice keeps two distinct contracts."""
    user, _ = await _company(session, storage, active=True)
    async with transactional(session):
        await delete_active_company(user.id, session)  # pyright: ignore[reportArgumentType]
    user2, _ = await _company(session, storage, active=True, email="co2@example.com")
    async with transactional(session):
        await delete_active_company(user2.id, session)  # pyright: ignore[reportArgumentType]

    rows = await _retained(session)
    assert len(rows) == 4
    assert len({r.storage_key for r in rows}) == 4
    assert all(_exists(storage, r.storage_key) for r in rows)


def test_plan_is_none_without_files():
    cp = CompanyProfile(
        id=1,
        name="n",
        company_id="1",
        address="a",
        contact_email="e@example.com",
        contact_first_name="f",
        contact_last_name="l",
        contact_mobile_phone="0501234567",
    )
    assert plan_contract_retention(cp, approved=True) is None


# ── retain_until: end of the tax year + 7 ─────────────────────────────────────


def _end_of_year_il(year: int) -> datetime:
    return datetime(year, 12, 31, 23, 59, 59, tzinfo=_IL).astimezone(timezone.utc)


@pytest.mark.parametrize(
    ("deleted_at", "until_year"),
    [
        # 1 January, 00:30 Israel time, is still 31 December in UTC.
        (datetime(2027, 1, 1, 0, 30, tzinfo=_IL), 2034),
        (datetime(2027, 1, 1, 12, 0, tzinfo=_IL), 2034),
        # 31 December, 23:30 Israel time: the deletion's year, not the next.
        (datetime(2026, 12, 31, 23, 30, tzinfo=_IL), 2033),
        (datetime(2026, 12, 31, 8, 0, tzinfo=timezone.utc), 2033),
        # Mid-year and a leap day.
        (datetime(2027, 2, 1, 10, 0, tzinfo=timezone.utc), 2034),
        (datetime(2028, 2, 29, 10, 0, tzinfo=timezone.utc), 2035),
    ],
)
def test_retain_until_is_the_end_of_the_tax_year_plus_seven(deleted_at, until_year):
    until = retain_until_for(deleted_at.astimezone(timezone.utc))
    assert until == _end_of_year_il(until_year)
    assert until.tzinfo == timezone.utc
    assert until.astimezone(_IL).date().isoformat() == f"{until_year}-12-31"


# ── the nightly purge ─────────────────────────────────────────────────────────


async def _row(
    session: AsyncSession,
    storage: LocalStorageProvider,
    *,
    retain_until: datetime,
    with_file: bool = True,
) -> RetainedDocument:
    key = (
        await storage.upload_file(_PDF, "contracts/c.pdf")
        if with_file
        else "contracts/already-gone.pdf"
    )
    row = RetainedDocument(
        kind=RetainedDocumentKind.CONTRACT_PDF,
        storage_key=key,
        deleted_company_id=1,
        company_name="n",
        retain_until=retain_until,
    )
    session.add(row)
    await session.commit()
    return row


@pytest.mark.asyncio
async def test_purge_removes_only_expired_documents(
    session: AsyncSession, storage: LocalStorageProvider
):
    now = datetime.now(timezone.utc)
    expired = await _row(session, storage, retain_until=now - timedelta(days=1))
    kept = await _row(session, storage, retain_until=now + timedelta(days=1))
    expired_id, expired_key = expired.id, expired.storage_key

    async with transactional(session):
        assert await purge_expired_retained_documents(session) == 1

    assert [r.id for r in await _retained(session)] == [kept.id]
    assert not _exists(storage, expired_key)
    assert _exists(storage, kept.storage_key)
    (audit,) = await _audits(session, "retained_document.purge")
    assert (audit.target_id, audit.actor_user_id) == (expired_id, None)


@pytest.mark.asyncio
async def test_purge_redelivery_is_a_no_op(
    session: AsyncSession, storage: LocalStorageProvider
):
    now = datetime.now(timezone.utc)
    await _row(session, storage, retain_until=now - timedelta(days=1))

    async with transactional(session):
        assert await purge_expired_retained_documents(session) == 1
    async with transactional(session):
        assert await purge_expired_retained_documents(session) == 0

    count = (
        await session.execute(
            select(func.count()).where(AuditLog.action == "retained_document.purge")  # pyright: ignore[reportArgumentType]
        )
    ).scalar_one()
    assert count == 1


@pytest.mark.asyncio
async def test_purge_deletes_a_row_whose_file_is_already_gone(
    session: AsyncSession, storage: LocalStorageProvider
):
    """A run that deleted the file but failed to commit is finished by the next."""
    now = datetime.now(timezone.utc)
    await _row(session, storage, retain_until=now - timedelta(days=1), with_file=False)

    async with transactional(session):
        assert await purge_expired_retained_documents(session) == 1
    assert await _retained(session) == []


@pytest.mark.asyncio
@pytest.mark.parametrize("failure", [False, ValueError("s3 down")])
async def test_purge_keeps_the_row_when_storage_refuses(
    session: AsyncSession, storage: LocalStorageProvider, failure
):
    now = datetime.now(timezone.utc)
    row = await _row(session, storage, retain_until=now - timedelta(days=1))
    mock = (
        AsyncMock(side_effect=failure)
        if isinstance(failure, Exception)
        else AsyncMock(return_value=failure)
    )

    with patch.object(storage, "delete_file", mock):
        async with transactional(session):
            assert await purge_expired_retained_documents(session) == 0

    assert [r.id for r in await _retained(session)] == [row.id]
    assert _exists(storage, row.storage_key)
