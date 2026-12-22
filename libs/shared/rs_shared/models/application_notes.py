"""Per-application admin notes: several dated, attributed notes per application."""

from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy import Boolean, DateTime, ForeignKey, Index, Integer, Text, text
from sqlmodel import Column, Field, SQLModel


class ApplicationNote(SQLModel, table=True):
    """One internal admin note on an application. Never shown to candidates.

    Personal data: erased with the candidate (tombstone paths) and with the
    application (DB cascade). ``is_legacy`` marks the single row that mirrors
    the deprecated ``application.admin_notes`` column during the expand phase
    (at most one per application, enforced by a partial unique index).
    """

    __tablename__ = "application_note"
    __table_args__ = (
        Index(
            "ix_application_note_application_created",
            "application_id",
            "created_at",
            "id",
        ),
        Index(
            "uq_application_note_legacy",
            "application_id",
            unique=True,
            postgresql_where=text("is_legacy"),
            sqlite_where=text("is_legacy"),
        ),
    )

    id: int | None = Field(default=None, primary_key=True)
    application_id: int = Field(
        sa_column=Column(
            Integer,
            ForeignKey("application.id", ondelete="CASCADE"),
            nullable=False,
        )
    )
    author_user_id: int | None = Field(
        default=None,
        sa_column=Column(
            Integer,
            ForeignKey("user.id", ondelete="SET NULL"),
            nullable=True,
            index=True,
        ),
    )
    body: str = Field(sa_column=Column(Text, nullable=False))
    is_legacy: bool = Field(
        default=False,
        sa_column=Column(Boolean, nullable=False, server_default=text("false")),
    )
    created_at: datetime = Field(
        default_factory=lambda: datetime.now(timezone.utc),
        sa_column=Column(DateTime(timezone=True), nullable=False),
    )
    # NULL until the body changes after creation.
    edited_at: datetime | None = Field(
        default=None, sa_column=Column(DateTime(timezone=True), nullable=True)
    )
