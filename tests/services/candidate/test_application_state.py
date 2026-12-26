"""Tests for rs_shared/services/candidate/application_state.py."""

import json
from pathlib import Path

import pytest

from rs_shared.enums import ApplicationStatus, CandidateApplicationState
from rs_shared.services.candidate.application_state import (
    CANDIDATE_STATE_LABELS,
    candidate_application_state,
    candidate_state_fields,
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


_LOCALE = Path(__file__).parents[3] / "frontend/src/locales/he/candidate.json"


def test_labels_match_what_the_site_shows():
    """The backend copy of the labels (used by the GDPR export) must say
    exactly what the candidate reads on the site."""
    site = json.loads(_LOCALE.read_text(encoding="utf-8"))["applications"]["state"]
    assert set(CANDIDATE_STATE_LABELS) == set(CandidateApplicationState)
    for state, label in CANDIDATE_STATE_LABELS.items():
        assert site[state.value]["label"] == label


@pytest.mark.parametrize(("status", "expected"), list(_EXPECTED_STATE.items()))
def test_candidate_state_fields_carry_value_and_label_only(status, expected):
    assert candidate_state_fields(status) == {
        "state": expected.value,
        "state_label": CANDIDATE_STATE_LABELS[expected],
    }
