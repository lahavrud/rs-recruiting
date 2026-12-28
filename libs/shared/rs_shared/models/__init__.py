"""Database models (SQLModel ORM).

Split by domain into submodules that mirror ``schemas/``. Everything is
re-exported here so ``from rs_shared.models import User`` (and
``from rs_shared.models import SQLModel`` for ``metadata``) keep working
unchanged, and so importing this package registers *every* table on
``SQLModel.metadata`` — the dev/test/local schema is built by
``SQLModel.metadata.create_all`` (see ``core/infrastructure/database.py`` and
``rules/migrations.md``: every table needs a model importable at
``create_all`` time).

Import order matters only in that each submodule imports the sibling classes its
relationships reference; importing this package pulls them all in.
"""

from sqlmodel import SQLModel

from rs_shared.models.admin_profile import AdminProfile
from rs_shared.models.application_notes import ApplicationNote
from rs_shared.models.applications import Application
from rs_shared.models.audit import AuditLog
from rs_shared.models.auth_tokens import (
    AccountDeletionToken,
    ActivationToken,
    DataExportRequest,
    InviteToken,
    PasswordResetToken,
    RefreshToken,
    UsedRefreshToken,
)
from rs_shared.models.email_outbox import EmailOutbox
from rs_shared.models.email_suppression import EmailSuppression
from rs_shared.models.identity import CandidateProfile, CompanyProfile, User
from rs_shared.models.jobs import Job
from rs_shared.models.login_throttle import LoginThrottle
from rs_shared.models.matching import MatchSuggestion
from rs_shared.models.mfa import MfaChallenge, MfaRecoveryCode, UserMfa
from rs_shared.models.quota import EmailQuota
from rs_shared.models.retained_document import RetainedDocument

__all__ = [
    "SQLModel",
    # identity
    "User",
    "CompanyProfile",
    "CandidateProfile",
    "AdminProfile",
    # jobs / applications / matching
    "Job",
    "Application",
    "ApplicationNote",
    "MatchSuggestion",
    # auth tokens
    "InviteToken",
    "ActivationToken",
    "RefreshToken",
    "UsedRefreshToken",
    "PasswordResetToken",
    "DataExportRequest",
    "AccountDeletionToken",
    "LoginThrottle",
    "UserMfa",
    "MfaRecoveryCode",
    "MfaChallenge",
    # audit / quota / email
    "AuditLog",
    "EmailQuota",
    "EmailOutbox",
    "EmailSuppression",
    # retention
    "RetainedDocument",
]
