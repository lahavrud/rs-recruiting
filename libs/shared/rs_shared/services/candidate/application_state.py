"""The coarse application state a candidate sees, mapped from the internal status.

The candidate API never sends ``ApplicationStatus``: admin stage names, and who
ended an application, stay internal. ``candidate_application_state`` is the
one place that collapses a status into ``CandidateApplicationState``.
"""

from rs_shared.enums import ApplicationStatus, CandidateApplicationState

_STATE_BY_STATUS: dict[ApplicationStatus, CandidateApplicationState] = {
    # Nothing done yet.
    ApplicationStatus.PENDING_ADMIN_REVIEW: CandidateApplicationState.RECEIVED,
    # Any active stage, internal RS stages and the employer's alike.
    ApplicationStatus.PENDING_CONTACT: CandidateApplicationState.IN_PROCESS,
    ApplicationStatus.IN_ADMIN_REVIEW: CandidateApplicationState.IN_PROCESS,
    ApplicationStatus.APPROVED_BY_ADMIN: CandidateApplicationState.IN_PROCESS,
    ApplicationStatus.INTERVIEWING: CandidateApplicationState.IN_PROCESS,
    ApplicationStatus.OFFER: CandidateApplicationState.IN_PROCESS,
    ApplicationStatus.HIRED: CandidateApplicationState.HIRED,
    # Every other ending reads the same, so the candidate can't tell who
    # ended it or why.
    ApplicationStatus.REJECTED_BY_COMPANY: CandidateApplicationState.CLOSED,
    ApplicationStatus.REJECTED_BY_ADMIN: CandidateApplicationState.CLOSED,
    ApplicationStatus.JOB_CLOSED: CandidateApplicationState.CLOSED,
    # Never shown today (withdrawn rows are filtered out), mapped so the
    # table stays total.
    ApplicationStatus.WITHDRAWN: CandidateApplicationState.CLOSED,
}


def candidate_application_state(
    status: ApplicationStatus,
) -> CandidateApplicationState:
    """The coarse state a candidate sees for an internal application status.

    The table must cover every ``ApplicationStatus``: a missing one raises
    ``KeyError`` instead of falling back to a guess, and the table-driven test
    fails as soon as a status is added without a row here.
    """
    return _STATE_BY_STATUS[status]
