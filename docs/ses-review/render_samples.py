"""Render the SES-review sample emails with fake data.

From the repo root:
    FRONTEND_BASE_URL=https://rs-recruiting.com \
        uv run python docs/ses-review/render_samples.py docs/ses-review/sample-emails

Writes <name>.html (the text/html part, as sent) and <name>.txt (a "Subject:" line,
a blank line, then the text/plain part, as sent) for each sample. An email with
extra headers (the status emails' List-Unsubscribe) has them above "Subject:".

Links, TTLs and labels come from the same helpers and constants the app's call
sites use, where the app has one; the comments name the call site for the rest.
"""

import sys
from pathlib import Path

import rs_shared.templates.email as E
from rs_shared.core.infrastructure.config import settings
from rs_shared.core.services import email_optout
from rs_shared.enums import ApplicationStatus
from rs_shared.services.admin.application_digest import STATUS_LABELS, _job_login_url
from rs_shared.services.auth.candidate_registration import (
    _CANDIDATE_ACTIVATION_TTL_HOURS,
)
from rs_shared.services.candidate.data_export import DATA_EXPORT_TTL_HOURS
from rs_shared.services.utils.admin_links import company_jobs_login_url

out = Path(sys.argv[1])
out.mkdir(parents=True, exist_ok=True)

B = settings.frontend_base_url
# The real token is signed with JWT_SECRET_KEY; a sample shows a placeholder, like
# the other links here, and the script needs no secret.
email_optout.unsubscribe_token = lambda profile_id: "SAMPLE-TOKEN"
# services/admin/decline_email.py and _job_close.py pass the candidate's profile id.
PROFILE_ID = 101
NEW = STATUS_LABELS[ApplicationStatus.PENDING_ADMIN_REVIEW]
JOB = "Property Operations Coordinator"
SUMMARY_JOBS = [
    {
        "title": JOB,
        "url": _job_login_url(B, 101),
        "company_name": "Sample Company A",
        "count": 2,
        "applicants": [
            {"name": "Dana Sample", "status_label": NEW},
            {"name": "Ron Example", "status_label": NEW},
        ],
        "more": 0,
    },
    {
        "title": "Building Maintenance Supervisor",
        "url": _job_login_url(B, 102),
        "company_name": "Sample Company B",
        "count": 1,
        "applicants": [{"name": "Lior Test", "status_label": NEW}],
        "more": 0,
    },
]

SAMPLES = {
    "01-candidate-activation": (
        "candidate_activation",
        (f"{B}/activate?token=SAMPLE-TOKEN", _CANDIDATE_ACTIVATION_TTL_HOURS),
        {},
    ),
    "02-password-reset": (
        "password_reset",
        (f"{B}/reset-password?token=SAMPLE-TOKEN",),
        {},
    ),
    "03-application-received": ("application_received", ("Dana Sample", JOB), {}),
    "04-application-decline": (
        "application_rejection",
        ("Dana Sample", JOB, PROFILE_ID),
        {},
    ),
    "05-job-closed-candidate": (
        "job_closed_candidate",
        ("Dana Sample", JOB, PROFILE_ID),
        {},
    ),
    "06-company-approval": (
        "approval",
        ("Sample Company A Ltd", f"{B}/activate?token=SAMPLE-TOKEN"),
        {},
    ),
    "07-company-invite": (
        "invite",
        # services/admin/invites.py passes no contact name.
        (f"{B}/register?token=SAMPLE-TOKEN",),
        {},
    ),
    "08-mfa-security-notice": (
        "mfa_security_notice",
        (),
        {
            "title": "אימות דו-שלבי הופעל",
            "message": (
                "אימות דו-שלבי הופעל בחשבון שלכם. מעכשיו כל כניסה תדרוש גם קוד"
                " מאפליקציית האימות, וכל שאר החיבורים לחשבון נותקו."
            ),
            "occurred_at": "28/12/2026 10:00 (שעון ישראל)",
            "ip": "203.0.113.7",
        },
    ),
    "09-admin-daily-summary": (
        "admin_application_digest",
        # services/admin/application_digest.py: with more than one job, the
        # button opens the admin home.
        (3, SUMMARY_JOBS, f"{B}/login?redirect=/admin"),
        {},
    ),
    "10-candidate-welcome": (
        "candidate_welcome",
        (f"{B}/login?redirect=/jobs", f"{B}/login?redirect=/candidate/profile"),
        {},
    ),
    "11-data-export-ready": (
        "data_export_ready",
        # core/tasks.py, build_data_export_task.
        (f"{B}/api/candidate/me/export/SAMPLE-TOKEN", DATA_EXPORT_TTL_HOURS),
        {},
    ),
    "12-account-deletion-confirmation": (
        "account_deletion_confirmation",
        # services/candidate/account_deletion.py.
        (f"{B}/candidate/delete-account?token=SAMPLE-TOKEN",),
        {},
    ),
    "13-company-registration-declined": ("rejection", ("Sample Company A Ltd",), {}),
    "14-job-contact-from-admin": (
        "job_contact",
        (
            JOB,
            "Sample Company A Ltd",
            "Sample note from the RS team about this job posting.",
        ),
        {},
    ),
    "15-job-posting-approved": (
        "job_approved",
        (JOB, "נתניה", company_jobs_login_url(B)),
        {},
    ),
    "16-job-posting-rejected": (
        "job_rejected",
        (JOB, "נתניה", company_jobs_login_url(B)),
        {},
    ),
}

for name, (kind, args, kwargs) in SAMPLES.items():
    email = getattr(E, f"build_{kind}_email")(*args, **kwargs)
    (out / f"{name}.html").write_text(email.html, encoding="utf-8")
    headers = "".join(f"{k}: {v}\n" for k, v in email.headers.items())
    (out / f"{name}.txt").write_text(
        f"{headers}Subject: {email.subject}\n\n{email.text}\n", encoding="utf-8"
    )
