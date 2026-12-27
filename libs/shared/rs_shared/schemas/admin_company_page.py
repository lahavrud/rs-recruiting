"""The admin's page for one company: who it is, where its account stands, its jobs."""

from datetime import datetime
from typing import Literal

from pydantic import BaseModel

from rs_shared.enums import JobStatus
from rs_shared.schemas.companies import CompanyProfileRead

# Where the company's account stands, for the page's status line and actions:
# - no_account: created by an admin, no user (nothing to approve; jobs only).
# - awaiting_approval: registered, the admin has not approved it.
# - link_expired: approved, but the activation link ran out unused; only a new
#   approval sends another, so it waits on the admin again.
# - invited: approved, with a live link; waits on the company to activate.
# - active: the company signs in.
CompanyAccountState = Literal[
    "no_account", "awaiting_approval", "link_expired", "invited", "active"
]


class CompanyPageJob(BaseModel):
    """One of the company's jobs. Its stage counts come from the shared counts
    endpoint (``/api/admin/jobs/application-counts``), which the page reads too."""

    id: int
    title: str
    status: JobStatus
    # When it last went live (approval, admin create, reopen); None if never.
    published_at: datetime | None
    created_at: datetime


class CompanyDeleteImpact(BaseModel):
    """What deleting the company takes with it (the DB cascades)."""

    jobs: int
    # Every application on its jobs, in any status (their notes go with them).
    applications: int
    # The company's sign-in account: 0 or 1.
    users: int


class AdminCompanyPage(BaseModel):
    """``GET /api/admin/companies/profile/{profile_id}/page``."""

    profile: CompanyProfileRead
    account: CompanyAccountState
    # Newest first.
    jobs: list[CompanyPageJob]
    delete_impact: CompanyDeleteImpact
