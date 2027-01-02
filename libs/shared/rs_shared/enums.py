"""Enumerations used across the application.

This module contains all enum types shared between models, schemas, and services.
Keeping enums separate avoids circular dependencies and maintains clean architecture.
"""

from enum import Enum


class UserRole(str, Enum):
    """User role enumeration."""

    ADMIN = "ADMIN"
    COMPANY = "COMPANY"
    CANDIDATE = "CANDIDATE"


class JobStatus(str, Enum):
    """Job status enumeration."""

    PENDING_APPROVAL = "PENDING_APPROVAL"
    PUBLISHED = "PUBLISHED"
    CLOSED = "CLOSED"


class ApplicationStatus(str, Enum):
    """Application (Match) status enumeration.

    The lifecycle (in pipeline order):

        PENDING_ADMIN_REVIEW → PENDING_CONTACT → IN_ADMIN_REVIEW
            → APPROVED_BY_ADMIN → INTERVIEWING → OFFER → HIRED
                                                      → REJECTED_BY_COMPANY
        PENDING_ADMIN_REVIEW → PENDING_CONTACT | REJECTED_BY_ADMIN
        PENDING_CONTACT      → IN_ADMIN_REVIEW | APPROVED_BY_ADMIN | REJECTED_BY_ADMIN
        IN_ADMIN_REVIEW      → APPROVED_BY_ADMIN | REJECTED_BY_ADMIN
        PENDING_ADMIN_REVIEW / PENDING_CONTACT / IN_ADMIN_REVIEW /
        APPROVED_BY_ADMIN → REJECTED_BY_ADMIN (RS screen-out, pre-employer)
        any active → WITHDRAWN (candidate) / JOB_CLOSED (admin closes the job)

    ``PENDING_CONTACT`` (admin approved the CV, a call is due) and
    ``IN_ADMIN_REVIEW`` (call done, admin judging) are internal RS stages: the
    employer sees an application only from ``APPROVED_BY_ADMIN`` on. The
    forward graph above is documented, not enforced; admin status changes are
    deliberately permissive (only a WITHDRAWN application is frozen).

    Rejection is split by actor: ``REJECTED_BY_ADMIN`` is an RS screen-out
    before the employer ever sees the candidate; ``REJECTED_BY_COMPANY`` is an
    employer's decline after review. The semantic groupings below
    (``is_terminal`` / ``is_active`` / ``company_visible`` / ``company_settable``
    / ``sort_weight``) are the single source of truth — derive from them rather
    than re-listing statuses at each call site.
    """

    PENDING_ADMIN_REVIEW = "PENDING_ADMIN_REVIEW"
    PENDING_CONTACT = "PENDING_CONTACT"
    IN_ADMIN_REVIEW = "IN_ADMIN_REVIEW"
    APPROVED_BY_ADMIN = "APPROVED_BY_ADMIN"
    INTERVIEWING = "INTERVIEWING"
    OFFER = "OFFER"
    HIRED = "HIRED"
    REJECTED_BY_COMPANY = "REJECTED_BY_COMPANY"
    REJECTED_BY_ADMIN = "REJECTED_BY_ADMIN"
    WITHDRAWN = "WITHDRAWN"
    JOB_CLOSED = "JOB_CLOSED"

    @property
    def is_active(self) -> bool:
        """Pre-decision — still in flight, counts against a job close."""
        return self in _ACTIVE_STATUSES

    @property
    def is_terminal(self) -> bool:
        """A final outcome — no further transitions expected."""
        return self in _TERMINAL_STATUSES

    @property
    def company_visible(self) -> bool:
        """Surfaced to the employer (post-push states only)."""
        return self in _COMPANY_VISIBLE_STATUSES

    @property
    def company_settable(self) -> bool:
        """The employer may move an application into this status."""
        return self in _COMPANY_SETTABLE_STATUSES

    @property
    def candidate_withdrawable(self) -> bool:
        """The candidate may withdraw: not yet sent to the company."""
        return self in _CANDIDATE_WITHDRAWABLE_STATUSES

    @property
    def sort_weight(self) -> int:
        """Display ordering for status-grouped lists (pipeline order)."""
        return _STATUS_SORT_ORDER.index(self)


# Pipeline order — drives ``sort_weight`` and the migration's enum definition.
_STATUS_SORT_ORDER: tuple[ApplicationStatus, ...] = (
    ApplicationStatus.PENDING_ADMIN_REVIEW,
    ApplicationStatus.PENDING_CONTACT,
    ApplicationStatus.IN_ADMIN_REVIEW,
    ApplicationStatus.APPROVED_BY_ADMIN,
    ApplicationStatus.INTERVIEWING,
    ApplicationStatus.OFFER,
    ApplicationStatus.HIRED,
    ApplicationStatus.REJECTED_BY_COMPANY,
    ApplicationStatus.REJECTED_BY_ADMIN,
    ApplicationStatus.WITHDRAWN,
    ApplicationStatus.JOB_CLOSED,
)

_ACTIVE_STATUSES: frozenset[ApplicationStatus] = frozenset(
    {
        ApplicationStatus.PENDING_ADMIN_REVIEW,
        ApplicationStatus.PENDING_CONTACT,
        ApplicationStatus.IN_ADMIN_REVIEW,
        ApplicationStatus.APPROVED_BY_ADMIN,
        ApplicationStatus.INTERVIEWING,
        ApplicationStatus.OFFER,
    }
)

_TERMINAL_STATUSES: frozenset[ApplicationStatus] = frozenset(
    {
        ApplicationStatus.HIRED,
        ApplicationStatus.REJECTED_BY_COMPANY,
        ApplicationStatus.REJECTED_BY_ADMIN,
        ApplicationStatus.WITHDRAWN,
        ApplicationStatus.JOB_CLOSED,
    }
)

_COMPANY_VISIBLE_STATUSES: frozenset[ApplicationStatus] = frozenset(
    {
        ApplicationStatus.APPROVED_BY_ADMIN,
        ApplicationStatus.INTERVIEWING,
        ApplicationStatus.OFFER,
        ApplicationStatus.HIRED,
        ApplicationStatus.REJECTED_BY_COMPANY,
    }
)

_COMPANY_SETTABLE_STATUSES: frozenset[ApplicationStatus] = frozenset(
    {
        ApplicationStatus.INTERVIEWING,
        ApplicationStatus.OFFER,
        ApplicationStatus.HIRED,
        ApplicationStatus.REJECTED_BY_COMPANY,
    }
)

# Until the CV is approved and sent to the employer (APPROVED_BY_ADMIN onwards)
# a candidate may withdraw. Editing is narrower: PENDING_ADMIN_REVIEW only.
_CANDIDATE_WITHDRAWABLE_STATUSES: frozenset[ApplicationStatus] = frozenset(
    {
        ApplicationStatus.PENDING_ADMIN_REVIEW,
        ApplicationStatus.PENDING_CONTACT,
        ApplicationStatus.IN_ADMIN_REVIEW,
    }
)

# Query-ready ordering of the active group, for SQL ``IN`` clauses and anywhere
# else a sequence is needed. Derived from ``is_active`` so it cannot drift, and
# ordered by the pipeline so generated SQL is stable and readable. Import this
# rather than re-deriving it per call site.
ACTIVE_APPLICATION_STATUSES: tuple[ApplicationStatus, ...] = tuple(
    s for s in _STATUS_SORT_ORDER if s in _ACTIVE_STATUSES
)


class CandidateApplicationState(str, Enum):
    """The coarse application state a candidate is allowed to see.

    The candidate API never sends ``ApplicationStatus``: admin stage names and
    the actor of a rejection stay internal. Each internal status collapses to
    one of these four (``candidate_application_state`` in
    ``services/candidate/application_state.py``). Values are lowercase so none of
    them equals an ``ApplicationStatus`` value, which keeps "no internal status
    in the candidate JSON" a plain substring check in tests.
    """

    RECEIVED = "received"
    IN_PROCESS = "in_process"
    CLOSED = "closed"
    HIRED = "hired"


class InviteTokenStatus(str, Enum):
    """Invite token lifecycle status."""

    PENDING = "PENDING"
    USED = "USED"
    EXPIRED = "EXPIRED"
    REVOKED = "REVOKED"


class MatchSuggestionStatus(str, Enum):
    """Admin decision on an AI-generated match suggestion."""

    DISMISSED = "DISMISSED"
    PUSHED = "PUSHED"


class EmailStatus(str, Enum):
    """Lifecycle of an ``EmailOutbox`` row.

        PENDING → SENDING → SENT
                          → FAILED    (permanent — will not be retried)
                  SENDING → PENDING   (transient failure; SQS redelivers)
        PENDING / SENDING → SUPPRESSED (every recipient is on the suppression
                                        list; never sent, terminal)

    SENDING is the crash-window marker: a row left in SENDING may or may not
    have reached the provider, so the worker refuses to resend it rather than
    risk a duplicate. See ``models/email_outbox.py``.
    """

    PENDING = "PENDING"
    SENDING = "SENDING"
    SENT = "SENT"
    FAILED = "FAILED"
    SUPPRESSED = "SUPPRESSED"


class EmailSuppressionReason(str, Enum):
    """Why an address is on the app's suppression list (``email_suppression``).

    BOUNCE: SES reported a permanent (hard) bounce. COMPLAINT: the recipient
    marked an email as spam. Transient bounces never suppress.
    """

    BOUNCE = "BOUNCE"
    COMPLAINT = "COMPLAINT"


class RetainedDocumentKind(str, Enum):
    """What a ``retained_document`` row holds (kept after its company is deleted).

    CONTRACT_PDF: the signed service agreement generated at approval.
    AGREEMENT_SIGNATURE: the signature image the company drew at registration,
    which the PDF embeds; kept so the signature can be shown on its own.
    """

    CONTRACT_PDF = "CONTRACT_PDF"
    AGREEMENT_SIGNATURE = "AGREEMENT_SIGNATURE"
