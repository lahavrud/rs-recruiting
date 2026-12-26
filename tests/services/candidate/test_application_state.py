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
from tests.conftest import CANDIDATE_STATE_BY_STATUS


def test_expected_state_table_covers_every_status():
    """A new ``ApplicationStatus`` fails here until someone decides what the
    candidate sees for it, instead of falling through silently."""
    assert set(CANDIDATE_STATE_BY_STATUS) == set(ApplicationStatus)


@pytest.mark.parametrize(("status", "expected"), CANDIDATE_STATE_BY_STATUS.items())
def test_candidate_application_state_maps_each_status(status, expected):
    assert candidate_application_state(status).value == expected


def test_no_coarse_state_value_equals_an_internal_status():
    internal = {s.value for s in ApplicationStatus}
    assert not internal & {s.value for s in CandidateApplicationState}


# Reads frontend/ on purpose: the labels the site renders live in the locale,
# and this is what keeps the backend copy honest. If the file is missing this
# must fail, never skip: a skipped drift check is a silent one.
_LOCALE = Path(__file__).parents[3] / "frontend/src/locales/he/candidate.json"


def test_labels_match_what_the_site_shows():
    """The backend copy of the labels (used by the GDPR export) must say
    exactly what the candidate reads on the site."""
    site = json.loads(_LOCALE.read_text(encoding="utf-8"))["applications"]["state"]
    assert set(CANDIDATE_STATE_LABELS) == set(CandidateApplicationState)
    for state, label in CANDIDATE_STATE_LABELS.items():
        assert site[state.value]["label"] == label


@pytest.mark.parametrize(("status", "expected"), CANDIDATE_STATE_BY_STATUS.items())
def test_candidate_state_fields_carry_value_and_label_only(status, expected):
    assert candidate_state_fields(status) == {
        "state": expected,
        "state_label": CANDIDATE_STATE_LABELS[CandidateApplicationState(expected)],
    }
