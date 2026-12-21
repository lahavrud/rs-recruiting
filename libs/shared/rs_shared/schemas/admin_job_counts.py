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
    company_name: str
    # Every active status is present (zeros included), so the UI can render a
    # fixed pipeline without defaulting missing keys.
    counts: dict[ApplicationStatus, int]
    # PENDING_ADMIN_REVIEW applications, oldest first.
    new_candidates: list[NewCandidate]
