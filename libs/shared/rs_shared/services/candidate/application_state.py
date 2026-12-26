"""The coarse application state a candidate sees, mapped from the internal status.

Nothing sent to the candidate carries ``ApplicationStatus`` (not the API, not
the GDPR export): admin stage names, and who ended an application, stay
internal. ``candidate_application_state`` is the one place that collapses a
status into ``CandidateApplicationState``.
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


# The Hebrew label the candidate sees for each state. The site renders these
# from ``frontend/src/locales/he/candidate.json`` (``applications.state.*``);
# this copy is for backend output such as the GDPR export, and a test keeps the
# two identical.
CANDIDATE_STATE_LABELS: dict[CandidateApplicationState, str] = {
    CandidateApplicationState.RECEIVED: "הוגשה",
    CandidateApplicationState.IN_PROCESS: "בתהליך",
    CandidateApplicationState.CLOSED: "הסתיימה",
    CandidateApplicationState.HIRED: "נבחרת לתפקיד",
}


def candidate_state_fields(status: ApplicationStatus) -> dict[str, str]:
    """The coarse state as candidate-facing fields: the value and its label."""
    state = candidate_application_state(status)
    return {"state": state.value, "state_label": CANDIDATE_STATE_LABELS[state]}
