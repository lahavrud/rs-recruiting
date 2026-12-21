"""Schemas for per-application admin notes."""

from datetime import datetime

from pydantic import BaseModel, ConfigDict, field_validator

NOTE_MAX_LENGTH = 4000


class ApplicationNoteBody(BaseModel):
    """Request body for creating or editing a note.

    The text is stripped before it is validated and stored, so a note of only
    whitespace is rejected rather than saved as an empty row.
    """

    body: str

    @field_validator("body")
    @classmethod
    def _strip_and_bound(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("note body must not be empty")
        if len(value) > NOTE_MAX_LENGTH:
            raise ValueError(f"note body must be at most {NOTE_MAX_LENGTH} characters")
        return value


class ApplicationNoteRead(BaseModel):
    """A note with its author's email (None once the author is deleted)."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    application_id: int
    author_user_id: int | None
    author_email: str | None
    body: str
    is_legacy: bool
    created_at: datetime
    edited_at: datetime | None
