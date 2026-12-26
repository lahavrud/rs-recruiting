"""Tests for rs_shared/services/candidate/application_state.py."""

import pytest

from rs_shared.enums import ApplicationStatus, CandidateApplicationState
from rs_shared.services.candidate.application_state import (
    candidate_application_state,
)

# The expected coarse state for every internal status. Spelled out here, not
# derived from the code under test, so a change to the mapping is a visible
# change to this table.
_EXPECTED_STATE: dict[ApplicationStatus, CandidateApplicationState] = {
    ApplicationStatus.PENDING_ADMIN_REVIEW: CandidateApplicationState.RECEIVED,
    ApplicationStatus.PENDING_CONTACT: CandidateApplicationState.IN_PROCESS,
    ApplicationStatus.IN_ADMIN_REVIEW: CandidateApplicationState.IN_PROCESS,
    ApplicationStatus.APPROVED_BY_ADMIN: CandidateApplicationState.IN_PROCESS,
    ApplicationStatus.INTERVIEWING: CandidateApplicationState.IN_PROCESS,
    ApplicationStatus.OFFER: CandidateApplicationState.IN_PROCESS,
    ApplicationStatus.HIRED: CandidateApplicationState.HIRED,
    ApplicationStatus.REJECTED_BY_COMPANY: CandidateApplicationState.CLOSED,
    ApplicationStatus.REJECTED_BY_ADMIN: CandidateApplicationState.CLOSED,
    ApplicationStatus.WITHDRAWN: CandidateApplicationState.CLOSED,
    ApplicationStatus.JOB_CLOSED: CandidateApplicationState.CLOSED,
}


def test_expected_state_table_covers_every_status():
    """A new ``ApplicationStatus`` fails here until someone decides what the
    candidate sees for it, instead of falling through silently."""
    assert set(_EXPECTED_STATE) == set(ApplicationStatus)


@pytest.mark.parametrize(("status", "expected"), list(_EXPECTED_STATE.items()))
def test_candidate_application_state_maps_each_status(status, expected):
    assert candidate_application_state(status) is expected


def test_no_coarse_state_value_equals_an_internal_status():
    internal = {s.value for s in ApplicationStatus}
    assert not internal & {s.value for s in CandidateApplicationState}
