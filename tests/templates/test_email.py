"""Tests for HTML email template builders."""

import os
from pathlib import Path

import pytest
from rs_shared.templates import email as email_module
from rs_shared.templates.email import (
    build_account_deletion_confirmation_html,
    build_admin_application_digest_html,
    build_application_received_html,
    build_application_rejection_html,
    build_approval_html,
    build_candidate_activation_html,
    build_candidate_welcome_html,
    build_data_export_ready_html,
    build_invite_html,
    build_job_closed_candidate_html,
    build_job_contact_html,
    build_job_updated_html,
    build_mfa_security_notice_html,
    build_new_job_html,
    build_new_registration_html,
    build_password_reset_html,
    build_rejection_html,
)

SNAPSHOT_DIR = Path(__file__).parent / "snapshots" / "html"

_DIGEST_JOBS = [
    {
        "title": "Backend <Engineer>",
        "url": "https://rs.test/login?redirect=%2Fadmin%2Fjobs%2F1",
        "company_name": "Acme & Sons",
        "count": 12,
        "applicants": [{"name": "Dana Levi", "status_label": "ממתין לבדיקה"}],
        "more": 11,
    },
    {
        "title": "מעצבת",
        "url": "https://rs.test/login?redirect=%2Fadmin%2Fjobs%2F2",
        "company_name": "Beta",
        "count": 1,
        "applicants": [{"name": "נועה כהן", "status_label": "נדחתה"}],
        "more": 0,
    },
]

# One sample per builder. Names carry markup/quotes so escaping is pinned too.
SNAPSHOT_CASES = {
    "invite": lambda: build_invite_html("https://rs.test/register?t=1&x=2"),
    "invite_named": lambda: build_invite_html("https://rs.test/register", "דנה <b>"),
    "approval": lambda: build_approval_html("אקמה & בניו", "https://rs.test/act?t=1"),
    "candidate_activation": lambda: build_candidate_activation_html(
        "https://rs.test/activate?t=1", 24
    ),
    "candidate_welcome": lambda: build_candidate_welcome_html(
        "https://rs.test/login?redirect=/jobs",
        "https://rs.test/login?redirect=/candidate/profile",
    ),
    "rejection": lambda: build_rejection_html("אקמה & בניו"),
    "application_rejection": lambda: build_application_rejection_html(
        "דנה לוי", 'מפתח "Backend" <senior>'
    ),
    "job_closed_candidate": lambda: build_job_closed_candidate_html(
        "דנה לוי", "מפתח Backend"
    ),
    "new_registration": lambda: build_new_registration_html(
        "אקמה & בניו",
        "515151515",
        "הרצל 1, תל אביב",
        "דנה לוי",
        "dana@example.com",
        "050-1234567",
        "https://rs.test/login?redirect=/admin/companies",
    ),
    "password_reset": lambda: build_password_reset_html("https://rs.test/reset?t=1"),
    "new_job": lambda: build_new_job_html(
        "מפתח Backend", "אקמה", "תל אביב", 7, "https://rs.test/admin/jobs/7"
    ),
    "job_updated": lambda: build_job_updated_html(
        "מפתח Backend", "אקמה", "תל אביב", 7, "OPEN", "https://rs.test/admin/jobs/7"
    ),
    "job_contact": lambda: build_job_contact_html(
        "מפתח Backend", "אקמה & בניו", "נא לעדכן <שכר>\nתודה"
    ),
    "job_contact_no_note": lambda: build_job_contact_html("מפתח Backend", "אקמה", ""),
    "application_received": lambda: build_application_received_html(
        "דנה לוי", "מפתח Backend", "אקמה"
    ),
    "admin_application_digest": lambda: build_admin_application_digest_html(
        13, _DIGEST_JOBS, "https://rs.test/login?redirect=/admin", "ועוד 2 משרות"
    ),
    "admin_application_digest_single": lambda: build_admin_application_digest_html(
        1, _DIGEST_JOBS[:1], "https://rs.test/login?redirect=/admin/jobs/1"
    ),
    "data_export_ready": lambda: build_data_export_ready_html(
        "https://rs.test/export/abc", 48
    ),
    "account_deletion_confirmation": lambda: build_account_deletion_confirmation_html(
        "https://rs.test/delete?t=1"
    ),
    "mfa_security_notice": lambda: build_mfa_security_notice_html(
        title="אימות דו-שלבי הופעל",
        message="הופעל אימות דו-שלבי בחשבונך.",
        occurred_at="21/11/2026 10:00 (שעון ישראל)",
        ip="1.2.3.4",
    ),
    "mfa_security_notice_no_ip": lambda: build_mfa_security_notice_html(
        title="x", message="<b>y</b>", occurred_at="t", ip=None
    ),
}


@pytest.fixture
def frozen_layout(monkeypatch):
    """Pin the parts of the base layout that vary by clock or environment."""
    real = email_module._base_ctx
    monkeypatch.setattr(
        email_module, "_base_ctx", lambda: {**real(), "footer_year": 2026}
    )
    monkeypatch.setattr(
        email_module._settings, "logo_public_url", "https://rs.test/l.png"
    )
    monkeypatch.setattr(email_module._settings, "frontend_base_url", "https://rs.test")
    monkeypatch.setattr(email_module._settings, "support_email", "support@rs.test")


@pytest.mark.parametrize("name", sorted(SNAPSHOT_CASES))
def test_html_matches_snapshot(name, frozen_layout):
    """Every email renders to exactly the bytes stored in snapshots/html/."""
    html = SNAPSHOT_CASES[name]()
    path = SNAPSHOT_DIR / f"{name}.html"
    if os.environ.get("UPDATE_SNAPSHOTS"):
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(html, encoding="utf-8")
    assert html == path.read_text(encoding="utf-8")


def test_build_invite_html_contains_url():
    url = "https://example.com/register?token=abc123"
    html = build_invite_html(url)
    assert url in html
    assert "RS" in html
    assert 'dir="rtl"' in html


def test_build_invite_html_with_contact_name():
    html = build_invite_html("https://example.com", contact_name="ישראל")
    assert "ישראל" in html


def test_build_approval_html_contains_company_and_url():
    url = "https://example.com/activate?token=xyz"
    html = build_approval_html("חברת בדיקה", url)
    assert "חברת בדיקה" in html
    assert url in html
    assert 'dir="rtl"' in html


def test_build_admin_application_digest_html_lists_jobs_and_overflow():
    html = build_admin_application_digest_html(
        total=13,
        jobs=[
            {
                "title": "Backend <Engineer>",
                "url": "https://rs.test/login?redirect=%2Fadmin%2Fjobs%2F1%3Fstage%3Dnew",
                "company_name": "Acme",
                "count": 12,
                "applicants": [
                    {"name": "Dana Levi", "status_label": "ממתין לבדיקה"},
                ],
                "more": 11,
            },
            {
                "title": "Designer",
                "url": "https://rs.test/login?redirect=%2Fadmin%2Fjobs%2F2%3Fstage%3Dnew",
                "company_name": "Beta",
                "count": 1,
                "applicants": [{"name": "Noa Cohen", "status_label": "נדחתה"}],
                "more": 0,
            },
        ],
        admin_url="https://rs.test/login?redirect=/admin",
    )

    assert 'dir="rtl"' in html
    assert "13" in html
    assert "Backend &lt;Engineer&gt;" in html  # autoescaped
    assert "Dana Levi" in html and "Noa Cohen" in html
    assert "ועוד 11" in html
    assert "ועוד 0" not in html
    assert 'href="https://rs.test/login?redirect=/admin"' in html
    for job_id in (1, 2):
        href = (
            f"https://rs.test/login?redirect=%2Fadmin%2Fjobs%2F{job_id}%3Fstage%3Dnew"
        )
        assert f'href="{href}"' in html
    assert "/admin/applications" not in html


def test_build_mfa_security_notice_html_escapes_and_shows_ip():
    html = build_mfa_security_notice_html(
        title="כותרת", message="<b>x</b>", occurred_at="21/11/2026 10:00", ip="1.2.3.4"
    )
    assert 'dir="rtl"' in html and "כותרת" in html
    assert "&lt;b&gt;x&lt;/b&gt;" in html
    assert "21/11/2026 10:00" in html and "1.2.3.4" in html
