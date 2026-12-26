"""Tests for rs_shared/services/candidate/export_payload.py.

Pure: the payload is built from in-memory rows, no database. The full ZIP
path (gather, serialize, upload) is covered in ``test_data_export.py``.
"""

from rs_shared.enums import ApplicationStatus, UserRole
from rs_shared.models import Application, CandidateProfile, User
from rs_shared.services.candidate.export_payload import serialize_export


def _rows(status: ApplicationStatus) -> tuple[User, CandidateProfile, Application]:
    user = User(id=1, email="p@test.com", hashed_password="x", role=UserRole.CANDIDATE)
    profile = CandidateProfile(id=2, user_id=1, full_name="Pure", email="p@test.com")
    app = Application(id=3, job_id=4, candidate_id=2, status=status)
    return user, profile, app


def test_payload_sections_and_version():
    user, profile, app = _rows(ApplicationStatus.PENDING_ADMIN_REVIEW)
    payload = serialize_export(user, profile, [app], [])
    assert payload["schema_version"] == "2.0"
    assert list(payload) == [
        "schema_version",
        "exported_at",
        "user",
        "profile",
        "applications",
        "audit_log",
    ]


def test_application_entry_has_coarse_state_not_internal_status():
    user, profile, app = _rows(ApplicationStatus.REJECTED_BY_COMPANY)
    [entry] = serialize_export(user, profile, [app], [])["applications"]
    assert (entry["state"], entry["state_label"]) == ("closed", "הסתיימה")
    assert "status" not in entry
    assert ApplicationStatus.REJECTED_BY_COMPANY.value not in str(entry)


def test_application_entry_has_submitted_at_but_no_updated_at():
    """updated_at would date staff moves that the coarse state hides."""
    user, profile, app = _rows(ApplicationStatus.INTERVIEWING)
    [entry] = serialize_export(user, profile, [app], [])["applications"]
    assert entry["submitted_at"] == app.created_at.isoformat()
    assert "updated_at" not in entry


def test_profile_may_be_missing():
    user, _, _ = _rows(ApplicationStatus.PENDING_ADMIN_REVIEW)
    assert serialize_export(user, None, [], [])["profile"] is None
