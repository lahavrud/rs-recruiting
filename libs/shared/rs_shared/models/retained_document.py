"""Business documents kept after the company they belong to is deleted.

Deleting a company deletes its account, jobs and applications, but RS must
keep the signed service agreement for years (הוראות מס הכנסה (ניהול פנקסי
חשבונות), s. 25; owner decision 2026-12-28: keep 7 years from the deletion).
So the deletion copies the contract PDF and the signature image to the
``retained/`` storage prefix and writes one row here per file
(``services/admin/retained_documents.py``). The nightly cleanup deletes the
file, then the row, once ``retain_until`` has passed.

The row must outlive the company, so it has no foreign key to it:
``deleted_company_id`` is the old ``companyprofile.id``, which is also the
``target_id`` of the ``company.delete`` audit row. It holds only what is
needed to find the document and show what it proves (who signed, when, from
which IP, under which terms version), nothing else from the profile.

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
    # The copy under retained/, never the company's original key. Unique: each
    # copy gets a fresh key, and the purge deletes by it.
    storage_key: str = Field(sa_column=Column(Text, nullable=False, unique=True))
    # companyprofile.id of the deleted company. No FK: the company is gone.
    deleted_company_id: int = Field(index=True)
    company_name: str = Field(sa_column=Column(Text, nullable=False))
    # ח.פ., as printed on the contract.
    company_registration_number: str | None = Field(default=None, max_length=9)
    # The profile's contact person when the company was deleted: the person who
    # registered and drew the signature, unless an admin changed the contact.
    signer_name: str | None = Field(default=None, max_length=201)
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
