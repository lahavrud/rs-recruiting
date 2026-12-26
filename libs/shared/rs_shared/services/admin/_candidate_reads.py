"""Admin candidate reads: the shared serializer.

Split out of ``candidates.py`` to keep it under the 300-line cap. Exercised
end-to-end via tests/services/admin/test_candidates.py.
"""

from sqlalchemy.orm import selectinload

from rs_shared.models import CandidateProfile
from rs_shared.schemas import CandidateAdminRead

SELECTIN_USER = selectinload(CandidateProfile.user)  # type: ignore[arg-type]


def to_admin_read(profile: CandidateProfile) -> CandidateAdminRead:
    """Build a ``CandidateAdminRead`` from an eagerly-loaded profile.

    Requires ``CandidateProfile.user`` to have been loaded via selectinload.
    """
    user = getattr(profile, "user", None)
    return CandidateAdminRead(
        id=profile.id,
        full_name=profile.full_name,
        email=profile.email,
        phone=profile.phone,
        resume_path=profile.resume_path,
        resume_summary=profile.resume_summary,
        linkedin_url=profile.linkedin_url,
        consent_given_at=profile.consent_given_at,
        consent_policy_version=profile.consent_policy_version,
        tos_accepted_at=profile.tos_accepted_at,
        tos_version=profile.tos_version,
        created_at=profile.created_at,
        deleted_at=profile.deleted_at,
        has_account=profile.user_id is not None,
        is_deleted=profile.deleted_at is not None,
        user_email=user.email if user else None,
        user_is_active=user.is_active if user else None,
    )
