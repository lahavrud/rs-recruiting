"""Render the SES-review sample emails with fake data.

From the repo root:
    FRONTEND_BASE_URL=https://rs-recruiting.com \
        uv run python docs/ses-review/render_samples.py docs/ses-review/sample-emails

Writes <name>.html (the text/html part, as sent) and <name>.txt (a "Subject:" line,
a blank line, then the text/plain part, as sent) for each sample.
"""

import sys
from pathlib import Path

import rs_shared.templates.email as E

out = Path(sys.argv[1])
out.mkdir(parents=True, exist_ok=True)

B = "https://rs-recruiting.com"
JOB = "Property Operations Coordinator"
DIGEST_JOBS = [
    {
        "title": JOB,
        "url": f"{B}/admin/jobs/101",
        "company_name": "Sample Company A",
        "count": 2,
        "applicants": [
            {"name": "Dana Sample", "status_label": "חדשה"},
            {"name": "Ron Example", "status_label": "חדשה"},
        ],
        "more": 0,
    },
    {
        "title": "Building Maintenance Supervisor",
        "url": f"{B}/admin/jobs/102",
        "company_name": "Sample Company B",
        "count": 1,
        "applicants": [{"name": "Lior Test", "status_label": "חדשה"}],
        "more": 0,
    },
]

SAMPLES = {
    "01-candidate-activation": (
        "candidate_activation",
        (f"{B}/activate?token=SAMPLE-TOKEN", 24),
        {},
    ),
    "02-password-reset": (
        "password_reset",
        (f"{B}/reset-password?token=SAMPLE-TOKEN",),
        {},
    ),
    "03-application-received": ("application_received", ("Dana Sample", JOB), {}),
    "04-application-decline": ("application_rejection", ("Dana Sample", JOB), {}),
    "05-job-closed-candidate": ("job_closed_candidate", ("Dana Sample", JOB), {}),
    "06-company-approval": (
        "approval",
        ("Sample Company A Ltd", f"{B}/activate?token=SAMPLE-TOKEN"),
        {},
    ),
    "07-company-invite": (
        "invite",
        (f"{B}/register?token=SAMPLE-TOKEN", "Sample Contact"),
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
    "09-admin-digest": (
        "admin_application_digest",
        (3, DIGEST_JOBS, f"{B}/admin/applications"),
        {},
    ),
    "10-candidate-welcome": (
        "candidate_welcome",
        (f"{B}/login?redirect=/jobs", f"{B}/login?redirect=/candidate/profile"),
        {},
    ),
    "11-data-export-ready": (
        "data_export_ready",
        (f"{B}/download?token=SAMPLE-TOKEN", 24),
        {},
    ),
    "12-account-deletion-confirmation": (
        "account_deletion_confirmation",
        (f"{B}/confirm-deletion?token=SAMPLE-TOKEN",),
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
}

for name, (kind, args, kwargs) in SAMPLES.items():
    email = getattr(E, f"build_{kind}_email")(*args, **kwargs)
    (out / f"{name}.html").write_text(email.html, encoding="utf-8")
    (out / f"{name}.txt").write_text(
        f"Subject: {email.subject}\n\n{email.text}\n", encoding="utf-8"
    )
