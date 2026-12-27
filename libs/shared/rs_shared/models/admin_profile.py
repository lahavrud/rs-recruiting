"""An admin's own details: name and phone (the admin settings page).

An admin is a bare ``User`` row (email, password, role). What the admin tells
about themself lives here, one row per admin at most, written on the first
save. No row reads as empty fields. The row goes with the user (FK cascade).
"""

from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy import DateTime, ForeignKey, Integer, String
from sqlmodel import Column, Field, SQLModel

FULL_NAME_MAX_LENGTH = 100
PHONE_MAX_LENGTH = 30


class AdminProfile(SQLModel, table=True):
    """An admin's name and phone. Both optional; personal data."""

    __tablename__ = "admin_profile"

    user_id: int = Field(
        sa_column=Column(
            Integer,
            ForeignKey("user.id", ondelete="CASCADE"),
            primary_key=True,
        )
    )
    full_name: str | None = Field(
        default=None,
        sa_column=Column(String(FULL_NAME_MAX_LENGTH), nullable=True),
    )
    phone: str | None = Field(
        default=None, sa_column=Column(String(PHONE_MAX_LENGTH), nullable=True)
    )
    created_at: datetime = Field(
        default_factory=lambda: datetime.now(timezone.utc),
        sa_column=Column(DateTime(timezone=True), nullable=False),
    )
    updated_at: datetime = Field(
        default_factory=lambda: datetime.now(timezone.utc),
        sa_column=Column(DateTime(timezone=True), nullable=False),
    )
