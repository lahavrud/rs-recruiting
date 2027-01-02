"""Candidate profile and application schemas."""

import os
import re
from datetime import datetime
from typing import Literal
from urllib.parse import urlparse

from pydantic import (
    BaseModel,
    ConfigDict,
    EmailStr,
    Field,
    computed_field,
    field_validator,
)

from rs_shared.core.services.file_validation import (
    UNSAFE_FILENAME_CHARS,
    has_invisible_chars,
)
from rs_shared.enums import ApplicationStatus, CandidateApplicationState
from rs_shared.schemas.jobs import JobRead


def _validate_phone_value(v: str | None) -> str | None:
    """Validate phone number format — Israeli mobile only.

    Accepts any input shape that, after stripping spaces / `+` / `-` / `(` / `)`,
    is exactly 10 digits starting with `05` (e.g. `0501234567`, `050-123-4567`,
    `+972 50 123 4567` does NOT pass — candidates must use the local form).
    """
    if v is None or v == "":
        return None
    pattern = r"^[+\d\s()-]*$"
    if not re.match(pattern, v):
        raise ValueError("Phone number may only contain digits, spaces, +, -, (, )")
    digits = re.sub(r"\D", "", v)
    if not re.fullmatch(r"05\d{8}", digits):
        raise ValueError("Phone must be a valid Israeli mobile number (05X-XXXXXXX)")
    return v


_URL_SCHEME_RE = re.compile(r"^[a-zA-Z][a-zA-Z0-9+.-]*://")


def _validate_linkedin_url_value(v: str | None) -> str | None:
    """Validate a LinkedIn URL, upgrading it to https.

    Only https linkedin.com URLs are ever stored (stored-XSS hardening, #775),
    but candidates type ``http://...`` or a bare ``linkedin.com/in/...``.
    Upgrade those instead of rejecting them (#1216); every other scheme
    (``javascript:``, ``ftp://``) still fails, and a bare value that isn't a
    linkedin.com address fails the host check after the upgrade.
    """
    if v is None or not v.strip():
        return None
    v = v.strip()
    if v.lower().startswith("http://"):
        v = "https://" + v[len("http://") :]
    elif not _URL_SCHEME_RE.match(v):
        v = "https://" + v
    parsed = urlparse(v)
    if parsed.scheme != "https":
        raise ValueError("LinkedIn URL must start with https://")
    hostname = parsed.hostname or ""
    if not (hostname == "linkedin.com" or hostname.endswith(".linkedin.com")):
        raise ValueError("LinkedIn URL must be a linkedin.com address")
    return v


class CandidateProfileCreate(BaseModel):
    """Schema for creating a candidate profile (application form)."""

    full_name: str = Field(..., min_length=2, max_length=100)
    email: EmailStr = Field(..., max_length=255)
    phone: str = Field(..., max_length=30)
    resume_path: str | None = None
    linkedin_url: str | None = Field(None, max_length=500)

    @field_validator("email", mode="before")
    @classmethod
    def normalize_email(cls, v: object) -> object:
        """Lowercase and trim, as registration does (``email.lower().strip()``),
        so the profile an application creates is found again by the account
        opened with the same address."""
        return v.lower().strip() if isinstance(v, str) else v

    @field_validator("resume_path")
    @classmethod
    def validate_resume_path(cls, v: str | None) -> str | None:
        """Validate resume path to prevent path traversal attacks.

        Note: This field is typically not set manually. The service layer
        handles file uploads and sets resume_path automatically with UUID-based
        identifiers from the storage provider.

        Security Rules:
        - Reject paths containing path traversal sequences ('../', '..\\')
        - Reject absolute paths (starting with '/' or '\\')
        - Allow None values (optional field)

        Args:
            v: The resume path to validate

        Returns:
            The validated path or None

        Raises:
            ValueError: If path contains malicious patterns
        """
        if v is None:
            return None

        # Reject paths with parent directory traversal sequences
        if "../" in v or "..\\" in v:
            raise ValueError(
                "Path cannot contain path traversal sequences ('../' or '..\\')"
            )

        # Reject absolute paths
        if v.startswith("/") or v.startswith("\\"):
            raise ValueError(
                "Path cannot be absolute (must not start with '/' or '\\')"
            )

        # Normalize the path to resolve any redundant separators
        normalized = os.path.normpath(v)

        # Additional check: ensure no path traversal after normalization
        if ".." in normalized:
            raise ValueError("Path cannot contain '..' (parent directory reference)")

        return normalized

    @field_validator("phone")
    @classmethod
    def validate_phone(cls, v: str) -> str:
        """Validate phone number format."""
        if not v.strip():
            raise ValueError("Phone number is required")
        result = _validate_phone_value(v)
        if result is None:
            raise ValueError("Phone number is required")
        return result

    @field_validator("linkedin_url")
    @classmethod
    def validate_linkedin_url(cls, v: str | None) -> str | None:
        """Validate LinkedIn URL format."""
        return _validate_linkedin_url_value(v)


class CandidateProfileRead(BaseModel):
    """Schema for reading candidate profile data."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    full_name: str
    email: str
    phone: str | None
    resume_path: str | None
    resume_summary: str | None = None
    linkedin_url: str | None
    consent_given_at: datetime | None
    consent_policy_version: str | None
    tos_accepted_at: datetime | None
    tos_version: str | None
    created_at: datetime
    status_emails_off_at: datetime | None = Field(
        default=None,
        description=(
            "When the candidate stopped the status-update emails (decline, "
            "job closed); null while they are sent."
        ),
    )
    user_id: int | None = Field(default=None, exclude=True)
    deleted_at: datetime | None = Field(default=None, exclude=True)

    @computed_field  # type: ignore[prop-decorator]
    @property
    def is_registered(self) -> bool:
        return self.user_id is not None

    @computed_field  # type: ignore[prop-decorator]
    @property
    def is_deleted(self) -> bool:
        """Tombstone state, mirroring ``CandidateAdminRead.is_deleted``.

        Applications outlive the candidate who submitted them, so every
        consumer of this schema can be handed a tombstoned row and needs to
        tell one apart without pattern-matching the scrubbed name or the
        synthetic ``deleted-N@deleted`` address.
        """
        return self.deleted_at is not None


class CandidateAdminRead(BaseModel):
    """Admin-only candidate profile read.

    Superset of ``CandidateProfileRead``: adds tombstone state, account-link
    status, and linked-user metadata for the admin candidates page.
    All fields are populated explicitly by the service layer (not via
    ``from_attributes``), since ``user_email`` / ``user_is_active`` come from
    the related ``User`` row rather than directly from ``CandidateProfile``.
    """

    id: int
    full_name: str
    email: str
    phone: str | None
    resume_path: str | None
    resume_summary: str | None = None
    linkedin_url: str | None
    consent_given_at: datetime | None
    consent_policy_version: str | None
    tos_accepted_at: datetime | None
    tos_version: str | None
    created_at: datetime
    deleted_at: datetime | None = None

    # Derived flags
    has_account: bool
    is_deleted: bool

    # Present when ``has_account=True``; None for anonymous leads
    user_email: str | None = None
    user_is_active: bool | None = None


class CandidateAdminDetail(CandidateAdminRead):
    """One person for the admin's person page: the admin read plus their last
    activity, dated by the candidates list's own definition
    (``services/admin/_candidate_activity``), so the page and the list row agree."""

    last_activity: datetime


class CandidateSearchApplication(BaseModel):
    """One application of a search hit: enough to show it as a job chip."""

    id: int
    job_id: int
    job_title: str
    status: ApplicationStatus


class CandidateSearchHit(BaseModel):
    """A person found by the admin's search: who, how to reach, where they applied."""

    id: int
    full_name: str
    phone: str | None
    email: str
    linkedin_url: str | None
    # The storage key the admin resume endpoint takes; None when no CV was uploaded.
    resume_path: str | None
    applications: list[CandidateSearchApplication]


class CandidateListMatch(BaseModel):
    """Why a row matched the page search, when the name, email and phone didn't.

    ``field`` says where the hit is (the CV text or a job title the person applied
    to); ``snippet`` is one trimmed line of text around the first hit, never HTML.
    """

    field: Literal["cv", "job"]
    snippet: str


class CandidateListRow(BaseModel):
    """One person on the admin candidates page: who, how to reach, where they stand."""

    id: int
    full_name: str
    email: str
    phone: str | None
    has_cv: bool
    is_deleted: bool
    created_at: datetime
    # The latest of the application changes, admin actions and the sign-up.
    last_activity: datetime
    applications: list[CandidateSearchApplication]
    match: CandidateListMatch | None = None


class CandidateMeRead(BaseModel):
    """Self-service candidate profile read.

    Returned by ``GET /api/candidate/me``. Pulls ``email`` from the linked
    ``User`` (since the auth identity is the source of truth) and exposes
    the editable identity fields + the consent record. Excludes admin-only
    fields like ``deleted_at`` and per-application ``resume_path`` snapshots
    (those live on ``Application``).
    """

    model_config = ConfigDict(from_attributes=True)

    id: int
    email: str
    full_name: str
    phone: str | None
    linkedin_url: str | None
    resume_path: str | None
    resume_filename: str | None
    consent_given_at: datetime | None
    consent_policy_version: str | None
    created_at: datetime
    status_emails_off_at: datetime | None = Field(
        default=None,
        description=(
            "When the candidate stopped the status-update emails (decline, "
            "job closed); null while they are sent."
        ),
    )


class CandidateEmailPreferencesUpdate(BaseModel):
    """The candidate's email preferences: only the status-update emails today.

    Every other email (confirmations, security, account) is essential and
    can't be turned off (#1287).
    """

    model_config = ConfigDict(extra="forbid")

    status_emails: bool = Field(
        description="Send the status-update emails (decline, job closed)."
    )


class CandidateMeUpdate(BaseModel):
    """Self-service candidate profile update.

    Editable fields only: ``full_name``, ``phone``, ``linkedin_url``,
    ``resume_filename`` (basename only — see validator).

    ``email`` is intentionally absent — auth identity is set at registration
    and a candidate-side email change requires re-verification, which is
    out of scope for MVP. The router rejects requests that include ``email``
    in the body (rather than silently dropping it).
    """

    model_config = ConfigDict(extra="forbid")

    full_name: str | None = Field(None, min_length=2, max_length=100)
    phone: str | None = Field(None, max_length=30)
    linkedin_url: str | None = Field(None, max_length=500)
    # 100-char cap covers any reasonable resume filename and keeps the
    # candidate-facing UI readable. Tighter than the DB column's
    # max_length=255 — the column bounds storage, this bounds policy.
    resume_filename: str | None = Field(None, max_length=100)

    @field_validator("phone")
    @classmethod
    def validate_phone(cls, v: str | None) -> str | None:
        """Phone is nullable on the model — explicit-null on PATCH clears it.

        Only ``full_name`` + ``email`` are mandatory identity on the profile;
        ``phone`` (along with ``linkedin_url`` and ``resume_path``) is
        autofill metadata for the apply form. The app-level invariant that
        an Application requires a phone is enforced at the apply-form
        endpoint, not here.
        """
        if v is None:
            return None
        return _validate_phone_value(v)

    @field_validator("linkedin_url")
    @classmethod
    def validate_linkedin_url(cls, v: str | None) -> str | None:
        return _validate_linkedin_url_value(v)

    @field_validator("resume_filename")
    @classmethod
    def validate_resume_filename(cls, v: str | None) -> str | None:
        """Shape-validate the resume filename label.

        The extension lock (must match the stored file's) is enforced at
        the service layer because the schema can't see profile state.
        Here we just reject path-traversal / unsafe characters so the
        label can't be used to smuggle anything weird into the storage
        key (which lives on a separate column anyway).
        """
        if v is None:
            return None
        stripped = v.strip()
        if not stripped:
            raise ValueError("resume_filename cannot be blank")
        # Reject path separators + traversal — defence in depth even
        # though the storage key is a separate column.
        if "/" in stripped or "\\" in stripped or ".." in stripped:
            raise ValueError("resume_filename cannot contain path separators")
        # Allow letters/digits/space/dot/hyphen/underscore/parentheses
        # plus a small set of locale punctuation. Reject obvious shell metas,
        # and control and format characters: a bidi override makes
        # ``cv<U+202E>fdp.exe`` read as ``cvexe.pdf``.
        unsafe = any(c in stripped for c in UNSAFE_FILENAME_CHARS)
        if unsafe or has_invisible_chars(stripped):
            raise ValueError("resume_filename contains unsafe characters")
        return stripped


class ApplicationSubmitted(BaseModel):
    """Public apply response.

    Deliberately carries no profile data or ids: a guest apply is matched to
    an existing profile by email, and echoing that profile (or even its id)
    would tell an unauthenticated caller who has applied before.
    """

    status: Literal["received"] = "received"


class ApplicationCreate(BaseModel):
    """Schema for creating an application (match)."""

    job_id: int
    candidate_id: int


class ApplicationStatusUpdate(BaseModel):
    """Schema for admin status updates on an application.

    status is required — use ApplicationUpdate for partial updates
    where status is optional.
    """

    status: ApplicationStatus
    admin_notes: str | None = Field(None, max_length=2000)
    # Optimistic precondition: apply only if the application is still in this
    # status, else 409. Lets an undo refuse to overwrite a later change.
    expected_status: ApplicationStatus | None = None
    # False for a move that only takes an earlier one back (the job page's
    # undo): the candidate already had whatever that status sends, so a
    # reopened-then-undone decline does not email them a second time. Only
    # honoured with ``expected_status``; admin-only, and audited as "(no email)".
    notify_candidate: bool = True


class DeclineEmailPreview(BaseModel):
    """RS's decline email for one application, as it would be sent now."""

    to: str
    subject: str
    html_body: str
    # When the candidate was last sent a decline for this application (kept
    # across a reopen); null if never.
    decline_emailed_at: datetime | None


class ApplicationUpdate(BaseModel):
    """Schema for updating an application."""

    status: ApplicationStatus | None = None
    admin_notes: str | None = Field(None, max_length=2000)


class ApplicationRead(BaseModel):
    """Schema for reading application data."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    job_id: int
    candidate_id: int
    status: ApplicationStatus
    admin_notes: str | None = Field(
        description=(
            "Deprecated: the single legacy note, kept during the expand phase. "
            "Use /applications/{id}/notes."
        ),
    )
    service_concept: str | None
    salary_expectations: str | None
    strength: str | None
    growth_area: str | None
    pushed_by_admin_id: int | None
    # When RS's decline email was last sent for this application (a reopen
    # keeps it); null if never.
    decline_emailed_at: datetime | None = None
    created_at: datetime
    updated_at: datetime


class ApplicationWithDetails(BaseModel):
    """Schema for application with related job and candidate details."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    job_id: int
    candidate_id: int
    status: ApplicationStatus
    admin_notes: str | None = Field(
        description=(
            "Deprecated: the single legacy note, kept during the expand phase. "
            "Use /applications/{id}/notes."
        ),
    )
    service_concept: str | None
    salary_expectations: str | None
    strength: str | None
    growth_area: str | None
    pushed_by_admin_id: int | None
    # When RS's decline email was last sent for this application (a reopen
    # keeps it); null if never.
    decline_emailed_at: datetime | None = None
    # The CV sent with this application (its own snapshot); None on legacy
    # rows, where the profile's ``candidate.resume_path`` is the only one.
    resume_path: str | None = None
    created_at: datetime
    updated_at: datetime
    job: JobRead
    candidate: CandidateProfileRead
    candidate_email_suppressed: bool = Field(
        default=False,
        description=(
            "The candidate's email address bounced hard or complained (SES), "
            "so the app no longer emails it."
        ),
    )


# --------------------------------------------------------------------------
# Candidate-facing application views
#
# Deliberately omit raw ``status`` and ``admin_notes`` — the candidate sees
# only the derived ``editable`` boolean. WITHDRAWN rows are filtered upstream
# in the service layer, so the field doesn't need to appear here either.
# --------------------------------------------------------------------------


class CandidateApplicationJobSummary(BaseModel):
    """Minimal job snapshot embedded in the candidate's application list rows."""

    id: int
    title: str
    closed: bool


class CandidateApplicationJobDetail(BaseModel):
    """Job snapshot embedded in the application detail view — adds description."""

    id: int
    title: str
    description: str
    closed: bool


class CandidateApplicationListItem(BaseModel):
    """Row shape for ``GET /api/candidate/me/applications``.

    Deliberately has no company field — the hiring company's identity must
    never be visible to a candidate (blind recruiting model).
    """

    id: int
    submitted_at: datetime
    # Coarse state only; the internal ``ApplicationStatus`` is never sent.
    state: CandidateApplicationState
    editable: bool
    job: CandidateApplicationJobSummary


class CandidateApplicationMyAnswers(BaseModel):
    """The candidate's own answers — what they submitted, not what admin saw."""

    service_concept: str | None
    salary_expectations: str | None
    strength: str | None
    growth_area: str | None


class CandidateApplicationResumeMeta(BaseModel):
    """Resume snapshot metadata — only filename + a present/absent flag."""

    filename: str
    snapshot_present: bool


class CandidateApplicationDetail(BaseModel):
    """Response for ``GET /api/candidate/me/applications/:id``.

    Deliberately has no company field — the hiring company's identity must
    never be visible to a candidate (blind recruiting model).
    """

    id: int
    submitted_at: datetime
    # Coarse state only; the internal ``ApplicationStatus`` is never sent.
    state: CandidateApplicationState
    editable: bool
    # Derived from status like ``editable``; a separate flag because withdrawal
    # stays open for longer than editing, without exposing the status itself.
    withdrawable: bool
    job: CandidateApplicationJobDetail
    my_answers: CandidateApplicationMyAnswers
    resume: CandidateApplicationResumeMeta | None
