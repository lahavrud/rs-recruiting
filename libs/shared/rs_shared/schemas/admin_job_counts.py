"""Per-job application counts for the admin home page."""

from datetime import datetime

from pydantic import BaseModel

from rs_shared.enums import ApplicationStatus, JobStatus


class NewCandidate(BaseModel):
    """A candidate whose application is waiting for first admin review."""

    application_id: int
    candidate_id: int
    full_name: str
    applied_at: datetime


class JobApplicationCounts(BaseModel):
    """One job's active-pipeline counts plus its pending candidates."""

    job_id: int
    title: str
    job_status: JobStatus
    # The companies list groups a company's jobs by it.
    company_id: int
    company_name: str
    # Every active status is present (zeros included), so the UI can render a
    # fixed pipeline without defaulting missing keys.
    counts: dict[ApplicationStatus, int]
    # PENDING_ADMIN_REVIEW applications, oldest first.
    new_candidates: list[NewCandidate]
    # The job's newest application in any status (withdrawn, rejected and
    # tombstoned candidates' included: it still arrived). None if it has none.
    last_application_at: datetime | None
    # A published job that has stopped drawing applications: nothing for
    # STALE_JOB_AFTER_DAYS (see the service). The home nudges the admin to close it.
    stale: bool
