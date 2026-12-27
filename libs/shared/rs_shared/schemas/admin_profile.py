"""Schemas for an admin's own details (the admin settings page)."""

from pydantic import BaseModel, ConfigDict, Field, field_validator

from rs_shared.models.admin_profile import FULL_NAME_MAX_LENGTH, PHONE_MAX_LENGTH
from rs_shared.schemas.candidates import _validate_phone_value

FULL_NAME_MIN_LENGTH = 2


class AdminProfileRead(BaseModel):
    """The calling admin's login email and details. Empty until first saved."""

    email: str
    full_name: str | None
    phone: str | None


class AdminProfileUpdate(BaseModel):
    """A partial update: only the fields sent change; null or blank clears one.

    The name is trimmed. The phone is an Israeli mobile (05X-XXXXXXX), the
    same rule as a candidate's. Any other key is a 422: the email and the
    account are not editable here, and a client sending them should hear so.
    """

    model_config = ConfigDict(extra="forbid")

    full_name: str | None = Field(None, max_length=FULL_NAME_MAX_LENGTH)
    phone: str | None = Field(None, max_length=PHONE_MAX_LENGTH)

    @field_validator("full_name")
    @classmethod
    def _trim_name(cls, v: str | None) -> str | None:
        if v is None or not v.strip():
            return None
        v = v.strip()
        if len(v) < FULL_NAME_MIN_LENGTH:
            raise ValueError(f"name must be at least {FULL_NAME_MIN_LENGTH} characters")
        return v

    @field_validator("phone")
    @classmethod
    def _check_phone(cls, v: str | None) -> str | None:
        if v is None or not v.strip():
            return None
        return _validate_phone_value(v.strip())
