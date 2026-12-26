"""The ``data.json`` payload of the candidate's GDPR export.

Kept apart from ``data_export.py`` (request, build, upload, download) so what
the candidate receives can be read, and reviewed, in one place.
"""

from __future__ import annotations

from datetime import datetime, timezone

from rs_shared.models import Application, AuditLog, CandidateProfile, User
from rs_shared.services.candidate.application_state import candidate_state_fields


def serialize_export(
    user: User,
    profile: CandidateProfile | None,
    applications: list[Application],
    audit_entries: list[AuditLog],
) -> dict:
    """Build the ``data.json`` payload (GDPR portability bundle).

    Schema is intentionally explicit + versioned so future tooling can parse
    historic exports. 2.0 replaced each application's internal ``status`` with
    the coarse ``state`` and its Hebrew ``state_label``, the values the
    candidate sees on the site, and dropped ``updated_at``, which dated staff
    moves that the coarse state hides (Lahav, 2026-12-26).

    Admin notes (``application.admin_notes`` and ``application_note``) are
    deliberately NOT exported: internal staff annotations (Lahav, 2026-12-21).
    Do not "fix" this by adding them, or by exporting the raw status.
    """
    return {
        "schema_version": "2.0",
        "exported_at": datetime.now(timezone.utc).isoformat(),
        "user": {
            "id": user.id,
            "email": user.email,
            "role": user.role.value,
            "is_active": user.is_active,
            "created_at": user.created_at.isoformat(),
        },
        "profile": None
        if profile is None
        else {
            "id": profile.id,
            "full_name": profile.full_name,
            "email": profile.email,
            "phone": profile.phone,
            "linkedin_url": profile.linkedin_url,
            "resume_filename": profile.resume_path,
            "consent_given_at": (
                profile.consent_given_at.isoformat()
                if profile.consent_given_at
                else None
            ),
            "consent_policy_version": profile.consent_policy_version,
            "consent_ip": profile.consent_ip,
            "consent_user_agent": profile.consent_user_agent,
            "tos_accepted_at": (
                profile.tos_accepted_at.isoformat() if profile.tos_accepted_at else None
            ),
            "tos_version": profile.tos_version,
            "created_at": profile.created_at.isoformat(),
        },
        "applications": [
            {
                "id": app.id,
                "job_id": app.job_id,
                **candidate_state_fields(app.status),
                "service_concept": app.service_concept,
                "salary_expectations": app.salary_expectations,
                "strength": app.strength,
                "growth_area": app.growth_area,
                "resume_filename": app.resume_path,
                "submitted_at": app.created_at.isoformat(),
            }
            for app in applications
        ],
        "audit_log": [
            {
                "action": entry.action,
                "target_type": entry.target_type,
                "target_id": entry.target_id,
                "detail": entry.detail,
                "ip_address": entry.ip_address,
                "created_at": entry.created_at.isoformat(),
            }
            for entry in audit_entries
        ],
    }
