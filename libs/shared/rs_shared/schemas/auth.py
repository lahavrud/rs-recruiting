"""Authentication and user schemas."""

import re
from datetime import datetime

from pydantic import (
    AwareDatetime,
    BaseModel,
    ConfigDict,
    EmailStr,
    Field,
    field_validator,
    model_validator,
)

from rs_shared.enums import UserRole

# bcrypt's input limit. Kept local (schemas import nothing from core) and
# asserted equal to security.BCRYPT_MAX_PASSWORD_BYTES by a test.
BCRYPT_MAX_PASSWORD_BYTES = 72


def _validate_password_complexity(v: str) -> str:
    """Enforce password complexity: min 8 chars, upper, lower, digit, special.

    Also caps the UTF-8 length at bcrypt's 72-byte limit (bcrypt>=5 raises
    above it). This is a byte limit, not a character one: Hebrew letters are 2
    bytes each, so a 40-letter Hebrew passphrase is already too long.
    """
    if len(v) < 8:
        raise ValueError("Password must be at least 8 characters long")
    if len(v.encode("utf-8")) > BCRYPT_MAX_PASSWORD_BYTES:
        raise ValueError("Password must be at most 72 bytes long")
    if not re.search(r"[A-Z]", v):
        raise ValueError("Password must contain at least one uppercase letter")
    if not re.search(r"[a-z]", v):
        raise ValueError("Password must contain at least one lowercase letter")
    if not re.search(r"\d", v):
        raise ValueError("Password must contain at least one digit")
    if not re.search(r"[^A-Za-z0-9]", v):
        raise ValueError("Password must contain at least one special character")
    return v


class UserRead(BaseModel):
    """Schema for reading user data (excludes sensitive fields)."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    email: str
    role: UserRole
    is_active: bool
    created_at: datetime


class LoginRequest(BaseModel):
    """Schema for login request."""

    email: EmailStr
    password: str
    remember_me: bool = False


class AccessTokenResponse(BaseModel):
    """Login/refresh response — refresh token delivered via HttpOnly cookie."""

    access_token: str
    token_type: str = "bearer"


class LoginResponse(BaseModel):
    """Login response: tokens, or the start of the second-factor step.

    For a user with MFA on, a correct password returns ``mfa_required=True``
    and a short-lived ``mfa_token`` instead of an access token, and no refresh
    cookie is set; ``POST /auth/mfa/verify`` completes the login.
    """

    access_token: str | None = None
    token_type: str = "bearer"
    mfa_required: bool = False
    mfa_token: str | None = None


class MfaEnrolmentStartResponse(BaseModel):
    """A pending TOTP secret: the QR is rendered client-side from the URI."""

    secret: str
    otpauth_uri: str


class MfaCodeRequest(BaseModel):
    """A current 6-digit TOTP code."""

    code: str = Field(min_length=6, max_length=8)


class MfaEnrolmentConfirmResponse(BaseModel):
    """MFA is on: recovery codes (shown once) + an access token whose
    ``mfa`` claim reflects it."""

    recovery_codes: list[str]
    access_token: str
    token_type: str = "bearer"


class MfaRecoveryCodesResponse(BaseModel):
    """A fresh set of recovery codes; the old ones no longer work."""

    recovery_codes: list[str]


class MfaStatusResponse(BaseModel):
    """The caller's MFA state, for the profile page."""

    enabled: bool
    recovery_codes_remaining: int


class MfaVerifyRequest(BaseModel):
    """The code step of a login: the challenge plus exactly one of the codes."""

    mfa_token: str = Field(min_length=1, max_length=128)
    code: str | None = Field(default=None, min_length=6, max_length=8)
    recovery_code: str | None = Field(default=None, min_length=10, max_length=16)

    @model_validator(mode="after")
    def _exactly_one_code(self) -> "MfaVerifyRequest":
        if (self.code is None) == (self.recovery_code is None):
            raise ValueError("send exactly one of code / recovery_code")
        return self


class TokenResponse(BaseModel):
    """Schema for token response."""

    access_token: str
    refresh_token: str
    token_type: str = "bearer"


class RefreshRequest(BaseModel):
    """Schema for requesting a new access token using a refresh token."""

    refresh_token: str = Field(..., max_length=512)


class ForgotPasswordRequest(BaseModel):
    """Schema for requesting a password reset email.

    `email` is a plain `str` (not `EmailStr`) so malformed addresses produce
    the same 200-OK as valid ones — Pydantic's 422 on `EmailStr` would
    distinguish "well-formed unknown email" from "malformed input" and leak
    a signal back to an attacker.
    """

    email: str = Field(..., max_length=255)


class ResetPasswordRequest(BaseModel):
    """Schema for completing a password reset with a token + new password."""

    token: str = Field(..., min_length=1, max_length=200)
    new_password: str = Field(..., min_length=8, max_length=128)

    @field_validator("new_password")
    @classmethod
    def validate_password(cls, v: str) -> str:
        return _validate_password_complexity(v)


class ChangePasswordRequest(BaseModel):
    """Authenticated in-session password change.

    Distinct from the forgot-password flow:
    * forgot-password issues an email reset link (anonymous-initiated).
    * this endpoint requires the existing session's access token AND the
      candidate's current password, then revokes every other refresh token
      so a stolen credential can no longer ride existing sessions.
    """

    current_password: str = Field(..., min_length=1, max_length=128)
    new_password: str = Field(..., min_length=8, max_length=128)
    # A current authenticator code. Required when the user has MFA on (every
    # enrolled admin); ignored for anyone else.
    mfa_code: str | None = Field(None, min_length=6, max_length=8)

    @field_validator("new_password")
    @classmethod
    def validate_new_password(cls, v: str) -> str:
        return _validate_password_complexity(v)


class CandidateRegisterRequest(BaseModel):
    """Schema for the candidate self-registration endpoint.

    Mirrors company registration password rules but is JSON instead of
    multipart — candidates upload nothing at registration time.
    """

    email: EmailStr
    password: str = Field(..., min_length=8, max_length=128)
    full_name: str = Field(..., min_length=1, max_length=255)
    privacy_accepted: bool
    terms_accepted: bool

    @field_validator("password")
    @classmethod
    def validate_password(cls, v: str) -> str:
        return _validate_password_complexity(v)

    @field_validator("full_name")
    @classmethod
    def validate_full_name(cls, v: str) -> str:
        stripped = v.strip()
        if not stripped:
            raise ValueError("Full name is required")
        return stripped


class ResendActivationRequest(BaseModel):
    """Schema for candidate resend-activation. Email-only; always 202 silent.

    ``email`` is a plain ``str`` (not ``EmailStr``) so malformed addresses
    produce the same 202 as valid ones (matches the ``ForgotPasswordRequest``
    enumeration-resistance pattern above).
    """

    email: str = Field(..., max_length=255)


class SessionRead(BaseModel):
    """One active session for the authenticated user.

    Returned by ``GET /auth/sessions``. Exposes only the DB id,
    timestamps, and the raw User-Agent stored at login time — no token
    material is ever returned.
    """

    model_config = ConfigDict(from_attributes=True)

    id: int
    created_at: AwareDatetime
    expires_at: AwareDatetime
    user_agent: str | None
    is_current: bool = False
