"""Business documents kept after the company they belong to is deleted.

Deleting a company deletes its account, jobs and applications, but RS must
keep the signed service agreement for 7 years from the end of the tax year
(הוראות מס הכנסה (ניהול פנקסי חשבונות), s. 25; owner decision 2026-12-28).
So the deletion leaves the contract PDF and the signature image in storage
and writes one row here per file, holding its existing storage key
(``services/admin/retained_documents.py``). The nightly cleanup deletes the
file, then the row, once ``retain_until`` has passed. Nothing else may delete
a key listed here.

The row must outlive the company, so it has no foreign key to it:
``deleted_company_id`` is the old ``companyprofile.id``, which is also the
``target_id`` of the ``company.delete`` audit row. It holds only what is
needed to find the document and show what it proves (when it was signed, from
which IP, under which terms version, and the company's contact person),
nothing else from the profile.

Finding a contract later: ``docs/runbooks/retained-contracts.md``.
"""

from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy import DateTime, Text
from sqlmodel import Column, Field, SQLModel

from rs_shared.enums import RetainedDocumentKind


class RetainedDocument(SQLModel, table=True):
    """One retained file of a deleted company, and when it may be purged."""

    __tablename__ = "retained_document"

    id: int | None = Field(default=None, primary_key=True)
    # Text, like email_suppression.reason, so a new kind needs no migration.
    kind: RetainedDocumentKind = Field(sa_column=Column(Text, nullable=False))
    # The company's own key (contracts/<uuid>.pdf, signatures/<uuid>.png),
    # left in place. Unique: uploads get fresh uuid keys, and the purge deletes
    # by it.
    storage_key: str = Field(sa_column=Column(Text, nullable=False, unique=True))
    # companyprofile.id of the deleted company. No FK: the company is gone.
    deleted_company_id: int = Field(index=True)
    company_name: str = Field(sa_column=Column(Text, nullable=False))
    # ח.פ., as printed on the contract.
    company_registration_number: str | None = Field(default=None, max_length=9)
    # The profile's contact person when the company was deleted. Usually the
    # person who registered and drew the signature, but nothing records that
    # (an admin can change the contact, and the PDF prints no name), so it is
    # not named as the signer.
    contact_name: str | None = Field(default=None, max_length=201)
    signed_at: datetime | None = Field(
        default=None, sa_column=Column(DateTime(timezone=True), nullable=True)
    )
    signer_ip: str | None = Field(default=None, max_length=45)
    terms_version: str | None = Field(default=None, max_length=20)
    retain_until: datetime = Field(
        sa_column=Column(DateTime(timezone=True), nullable=False, index=True)
    )
    created_at: datetime = Field(
        default_factory=lambda: datetime.now(timezone.utc),
        sa_column=Column(DateTime(timezone=True), nullable=False),
    )
