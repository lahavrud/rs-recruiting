"""Custom domain exceptions for service layer."""


class AuthError(Exception):
    """Base exception for authentication-related errors."""

    pass


class EmailAlreadyExistsError(AuthError):
    """Raised when attempting to register with an email that already exists."""

    def __init__(self, email: str) -> None:
        self.email = email
        super().__init__(f"Email {email} is already registered")


class InvalidCredentialsError(AuthError):
    """Raised when login credentials are invalid."""

    pass


class InvalidInviteTokenError(AuthError):
    """Raised when a registration invite token is missing, invalid, or expired."""

    pass


class InactiveUserError(AuthError):
    """Raised when attempting to authenticate an inactive user."""

    pass


class PendingApprovalError(AuthError):
    """Raised when a company user is inactive and awaiting admin approval."""

    pass


class PendingActivationError(AuthError):
    """Raised when the company has not yet clicked the activation link."""

    pass


class InvalidActivationTokenError(AuthError):
    """Raised when an activation token is invalid, expired, or already used."""

    pass


class ActivationTokenAlreadyUsedError(InvalidActivationTokenError):
    """Raised when a used activation token belongs to an already-active account.

    Mail scanners open links before the person does, and people click twice;
    the client can then say "already active, log in" instead of "invalid".
    A subclass, so existing `except InvalidActivationTokenError` still holds.
    """

    pass


class InvalidPasswordResetTokenError(AuthError):
    """Raised when a password-reset token is missing, expired, or already used."""

    pass


class AccountLockedError(AuthError):
    """Raised when an account is locked after too many failed login attempts."""

    def __init__(self, minutes_remaining: int) -> None:
        self.minutes_remaining = minutes_remaining
        super().__init__(
            f"Account temporarily locked. Try again in {minutes_remaining} minute(s)."
        )


class InvalidMfaCodeError(AuthError):
    """A TOTP or recovery code was wrong, replayed, or malformed."""

    pass


class MfaChallengeExpiredError(AuthError):
    """The login's code step is unknown, expired or used up; start over."""

    pass


class MfaLockedError(AuthError):
    """Too many wrong login codes for this account (from any address)."""

    def __init__(self, minutes_remaining: int) -> None:
        self.minutes_remaining = minutes_remaining
        super().__init__(f"Too many wrong codes. Try again in {minutes_remaining} min.")


class MfaAlreadyEnabledError(AuthError):
    """Enrolment was requested for a user who already has MFA on."""

    pass


class MfaNotEnrolledError(AuthError):
    """An MFA action needs an enrolment (pending or enabled) that isn't there."""

    pass


class CompanyNotFoundError(Exception):
    """Raised when a company user is not found."""

    pass


class CompanyNotPendingError(Exception):
    """Raised when attempting to approve/reject a company that is not pending."""

    pass


class JobNotFoundError(Exception):
    """Raised when a job is not found."""

    pass


class JobNotOwnedByCompanyError(Exception):
    """Raised when attempting to modify a job that is not owned by the company."""

    pass


class JobCannotBeDeletedError(Exception):
    """Raised when attempting to delete a job that cannot be deleted."""

    pass


class JobCannotBeUpdatedError(Exception):
    """Raised when attempting to update a job that cannot be updated."""

    pass


class CompanyHasNoAccountError(Exception):
    """Raised when emailing a company that has no user account.

    Admin-created company profiles have no inbox the system sends to (the
    profile's contact email is for reference only), so the send is refused
    instead of silently skipped.
    """

    pass


class JobNotPendingError(Exception):
    """Raised when attempting to approve/reject a job that is not pending."""

    pass


class JobNotPublishedError(Exception):
    """Raised when pushing a match onto a job that is not PUBLISHED.

    The match feed filters to PUBLISHED at query time, so a job closed between
    the feed load and the push would otherwise yield an application on a closed
    job — one the close cascade has already run past and will never sweep.
    """

    pass


class ApplicationAlreadyExistsError(Exception):
    """Raised when attempting to create an application that already exists.

    Used as a fallback / safety net. The apply flow prefers the
    role-specific ``ApplicationAlreadyEditableError`` /
    ``ApplicationAlreadyLockedError`` so the candidate-side response can
    differentiate without leaking admin-internal status — candidates
    never see raw ``Application.status``.
    """

    def __init__(self, job_id: int, candidate_id: int) -> None:
        self.job_id = job_id
        self.candidate_id = candidate_id
        super().__init__(
            f"Application already exists for job {job_id} and candidate {candidate_id}"
        )


class ApplicationAlreadyEditableError(Exception):
    """Raised when a candidate re-applies to a job they already have a NEW
    application for. Carries the application_id so the frontend can redirect
    the candidate straight to their existing application's edit page."""

    def __init__(self, application_id: int) -> None:
        self.application_id = application_id
        super().__init__(
            f"Candidate already has an editable application: {application_id}"
        )


class ApplicationAlreadyLockedError(Exception):
    """Raised when a candidate re-applies to a job they already have a
    non-NEW, non-WITHDRAWN application for.

    Does NOT carry the application_id — the candidate doesn't get to navigate
    to non-editable applications (Sprint 11 rule: candidates never see raw
    ``Application.status``)."""

    pass


class ApplicationNotFoundError(Exception):
    """Raised when an application is not found."""

    pass


class ApplicationNoteNotFoundError(Exception):
    """Raised when an application note is not found (or not on that application)."""

    pass


class InviteNotFoundError(Exception):
    """Raised when an invite token record is not found."""

    pass


class InviteAlreadyRevokedError(Exception):
    """Raised when attempting to revoke or resend a non-pending invite."""

    pass


class InvitePendingForEmailError(Exception):
    """Raised when a pending invite already exists for the given email."""

    def __init__(self, email: str) -> None:
        self.email = email
        super().__init__(f"A pending invite already exists for {email}")


class InvalidApplicationStatusTransitionError(Exception):
    """Raised when attempting an invalid application status transition."""

    pass


class InvalidCursorError(Exception):
    """Raised when a pagination cursor is malformed or unparseable."""

    pass


class CandidateNotFoundError(Exception):
    """Raised when a candidate profile is not found."""

    pass


class ApplicationStatusConflictError(Exception):
    """Raised when an admin status change names the status it expects the
    application to be in (``expected_status``) and it has since moved on, e.g.
    an undo that would otherwise revert someone else's later change."""

    pass


class ApplicationNotEditableError(Exception):
    """Raised when a candidate tries to edit or withdraw an application that is
    no longer NEW. WITHDRAWN applications map to 404 (invisible) instead."""

    pass


class InvalidAccountDeletionTokenError(AuthError):
    """Raised when an account deletion token is invalid, expired, or already used."""

    pass


class CandidateAlreadyDeletedError(Exception):
    """Raised when attempting to tombstone an already-deleted candidate profile."""

    pass
