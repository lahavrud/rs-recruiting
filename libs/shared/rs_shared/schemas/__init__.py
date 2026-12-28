"""Domain-scoped Pydantic schemas — re-exported for backward compatibility.

Import from the domain modules directly for new code:
  from rs_shared.schemas.auth import UserRead
  from rs_shared.schemas.jobs import JobRead
  ...

All existing ``from rs_shared.schemas import X`` statements continue to work
through this barrel.
"""

from rs_shared.schemas.admin_job_counts import JobApplicationCounts, NewCandidate
from rs_shared.schemas.admin_profile import AdminProfileRead, AdminProfileUpdate
from rs_shared.schemas.application_notes import (
    NOTE_MAX_LENGTH,
    ApplicationNoteBody,
    ApplicationNoteRead,
)
from rs_shared.schemas.audit import AuditLogRead, CandidateActivityEvent
from rs_shared.schemas.auth import (
    AccessTokenResponse,
    CandidateRegisterRequest,
    ChangePasswordRequest,
    ForgotPasswordRequest,
    LoginRequest,
    RefreshRequest,
    ResendActivationRequest,
    ResetPasswordRequest,
    SessionRead,
    TokenResponse,
    UserRead,
    _validate_password_complexity,
)
from rs_shared.schemas.candidates import (
    ApplicationCreate,
    ApplicationRead,
    ApplicationStatusUpdate,
    ApplicationSubmitted,
    ApplicationUpdate,
    ApplicationWithDetails,
    CandidateAdminRead,
    CandidateApplicationDetail,
    CandidateApplicationJobDetail,
    CandidateApplicationJobSummary,
    CandidateApplicationListItem,
    CandidateApplicationMyAnswers,
    CandidateApplicationResumeMeta,
    CandidateListMatch,
    CandidateListRow,
    CandidateMeRead,
    CandidateMeUpdate,
    CandidateProfileCreate,
    CandidateProfileRead,
    CandidateSearchApplication,
    CandidateSearchHit,
    DeclineEmailPreview,
)
from rs_shared.schemas.companies import (
    ActiveCompanyRead,
    ApprovedCompanyRead,
    CompanyApplicationCandidateRead,
    CompanyApplicationRead,
    CompanyDataExport,
    CompanyProfileAdminCreate,
    CompanyProfileAdminUpdate,
    CompanyProfileCreate,
    CompanyProfileRead,
    CompanyProfileSelfUpdate,
    CompanyStats,
    PendingCompanyCount,
    PendingCompanyRead,
    UserCreate,
    UserWithCompanyRead,
)
from rs_shared.schemas.invites import (
    InviteMetadataPublic,
    InviteTokenCreate,
    InviteTokenRead,
)
from rs_shared.schemas.jobs import (
    JOB_REQ_MAX_COUNT,
    JOB_REQ_MIN_COUNT,
    JOB_REQ_TEXT_MAX,
    JOB_SHORT_DESC_MAX,
    JOB_TAG_MAX_COUNT,
    JOB_TAG_MAX_LEN,
    JobAdminCreate,
    JobAdminDetail,
    JobAdminUpdate,
    JobCompanyContact,
    JobContactEmailRequest,
    JobCreate,
    JobPublicRead,
    JobRead,
    JobRequirementItem,
    JobUpdate,
)

__all__ = [
    "AdminProfileRead",
    "AdminProfileUpdate",
    # admin job counts
    "JobApplicationCounts",
    "NewCandidate",
    # auth
    "AccessTokenResponse",
    "CandidateRegisterRequest",
    "ChangePasswordRequest",
    "ForgotPasswordRequest",
    "LoginRequest",
    "RefreshRequest",
    "ResendActivationRequest",
    "ResetPasswordRequest",
    "SessionRead",
    "TokenResponse",
    "UserRead",
    "_validate_password_complexity",
    # companies
    "ActiveCompanyRead",
    "ApprovedCompanyRead",
    "CompanyApplicationCandidateRead",
    "CompanyApplicationRead",
    "CompanyDataExport",
    "CompanyProfileAdminCreate",
    "CompanyProfileAdminUpdate",
    "CompanyProfileCreate",
    "CompanyProfileRead",
    "CompanyProfileSelfUpdate",
    "CompanyStats",
    "PendingCompanyCount",
    "PendingCompanyRead",
    "UserCreate",
    "UserWithCompanyRead",
    # jobs
    "JOB_REQ_MAX_COUNT",
    "JOB_REQ_MIN_COUNT",
    "JOB_REQ_TEXT_MAX",
    "JOB_SHORT_DESC_MAX",
    "JOB_TAG_MAX_COUNT",
    "JOB_TAG_MAX_LEN",
    "JobAdminCreate",
    "JobAdminUpdate",
    "JobContactEmailRequest",
    "JobCreate",
    "JobPublicRead",
    "JobRead",
    "JobAdminDetail",
    "JobCompanyContact",
    "JobRequirementItem",
    "JobUpdate",
    # candidates
    "NOTE_MAX_LENGTH",
    "ApplicationNoteBody",
    "ApplicationNoteRead",
    "ApplicationCreate",
    "ApplicationRead",
    "ApplicationStatusUpdate",
    "ApplicationSubmitted",
    "ApplicationUpdate",
    "ApplicationWithDetails",
    "DeclineEmailPreview",
    "CandidateApplicationDetail",
    "CandidateApplicationJobDetail",
    "CandidateApplicationJobSummary",
    "CandidateApplicationListItem",
    "CandidateApplicationMyAnswers",
    "CandidateApplicationResumeMeta",
    "CandidateAdminRead",
    "CandidateMeRead",
    "CandidateMeUpdate",
    "CandidateProfileCreate",
    "CandidateProfileRead",
    "CandidateListMatch",
    "CandidateListRow",
    "CandidateSearchApplication",
    "CandidateSearchHit",
    # invites
    "InviteMetadataPublic",
    "InviteTokenCreate",
    "InviteTokenRead",
    # audit
    "AuditLogRead",
    "CandidateActivityEvent",
]
