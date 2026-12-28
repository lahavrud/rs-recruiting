"""Model tests for RetainedDocument."""

from datetime import datetime, timezone

import pytest
from sqlalchemy.exc import IntegrityError

from rs_shared.enums import RetainedDocumentKind
from rs_shared.models import RetainedDocument

_UNTIL = datetime(2033, 12, 28, tzinfo=timezone.utc)


def _doc(key: str) -> RetainedDocument:
    return RetainedDocument(
        kind=RetainedDocumentKind.CONTRACT_PDF,
        storage_key=key,
        deleted_company_id=42,
        company_name="Co",
        retain_until=_UNTIL,
    )


@pytest.mark.asyncio
async def test_storage_key_is_unique(session):
    """Each retained copy has its own key; the purge deletes by it."""
    session.add(_doc("retained/contracts/a.pdf"))
    await session.flush()

    session.add(_doc("retained/contracts/a.pdf"))
    with pytest.raises(IntegrityError):
        await session.flush()


@pytest.mark.asyncio
async def test_defaults_and_no_company_fk(session):
    """deleted_company_id points at a company that no longer exists."""
    row = _doc("retained/contracts/b.pdf")
    session.add(row)
    await session.flush()

    assert row.id is not None
    assert row.created_at is not None
    assert (row.contact_name, row.signed_at, row.signer_ip, row.terms_version) == (
        None,
        None,
        None,
        None,
    )
