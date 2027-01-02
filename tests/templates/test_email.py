"""Tests for HTML email template builders."""

import os
import re
from pathlib import Path

import pytest

from rs_shared.core.services.email_mime import validate_headers
from rs_shared.core.services.email_optout import profile_id_from_token
from rs_shared.templates import email as email_module
from rs_shared.templates.email import (
    build_account_deletion_confirmation_email,
    build_admin_application_digest_email,
    build_application_received_email,
    build_application_rejection_email,
    build_approval_email,
    build_candidate_activation_email,
    build_candidate_welcome_email,
    build_data_export_ready_email,
    build_invite_email,
    build_job_approved_email,
    build_job_closed_candidate_email,
    build_job_contact_email,
    build_job_rejected_email,
    build_job_updated_email,
    build_mfa_security_notice_email,
    build_new_job_email,
    build_new_registration_email,
    build_password_reset_email,
    build_rejection_email,
)
from rs_shared.templates.email_blocks import EmailBlocks, Para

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
    "invite": lambda: build_invite_email("https://rs.test/register?t=1&x=2"),
    "invite_named": lambda: build_invite_email("https://rs.test/register", "דנה <b>"),
    "approval": lambda: build_approval_email("אקמה & בניו", "https://rs.test/act?t=1"),
    "candidate_activation": lambda: build_candidate_activation_email(
        "https://rs.test/activate?t=1", 24
    ),
    "candidate_welcome": lambda: build_candidate_welcome_email(
        "https://rs.test/login?redirect=/jobs",
        "https://rs.test/login?redirect=/candidate/profile",
    ),
    "rejection": lambda: build_rejection_email("אקמה & בניו"),
    "application_rejection": lambda: build_application_rejection_email(
        "דנה לוי", 'מפתח "Backend" <senior>', 42
    ),
    "job_closed_candidate": lambda: build_job_closed_candidate_email(
        "דנה לוי", "מפתח Backend", 42
    ),
    "new_registration": lambda: build_new_registration_email(
        "אקמה & בניו",
        "515151515",
        "הרצל 1, תל אביב",
        "דנה לוי",
        "dana@example.com",
        "050-1234567",
        "https://rs.test/login?redirect=/admin/companies",
    ),
    "password_reset": lambda: build_password_reset_email("https://rs.test/reset?t=1"),
    "new_job": lambda: build_new_job_email(
        "מפתח Backend", "אקמה", "תל אביב", 7, "https://rs.test/admin/jobs/7"
    ),
    "job_updated": lambda: build_job_updated_email(
        "מפתח Backend", "אקמה", "תל אביב", 7, "OPEN", "https://rs.test/admin/jobs/7"
    ),
    "job_contact": lambda: build_job_contact_email(
        "מפתח Backend", "אקמה & בניו", "נא לעדכן <שכר>\nתודה"
    ),
    "job_approved": lambda: build_job_approved_email(
        'מפתח "Backend" <senior>',
        "תל אביב & המרכז",
        "https://rs.test/login?redirect=%2Fcompany%2Fjobs",
    ),
    "job_rejected": lambda: build_job_rejected_email(
        'מפתח "Backend" <senior>',
        "תל אביב & המרכז",
        "https://rs.test/login?redirect=%2Fcompany%2Fjobs",
    ),
    "job_contact_no_note": lambda: build_job_contact_email("מפתח Backend", "אקמה", ""),
    "application_received": lambda: build_application_received_email(
        "דנה לוי", "מפתח Backend"
    ),
    "admin_application_digest": lambda: build_admin_application_digest_email(
        13, _DIGEST_JOBS, "https://rs.test/login?redirect=/admin", "ועוד 2 משרות"
    ),
    "admin_application_digest_single": lambda: build_admin_application_digest_email(
        1, _DIGEST_JOBS[:1], "https://rs.test/login?redirect=/admin/jobs/1"
    ),
    "data_export_ready": lambda: build_data_export_ready_email(
        "https://rs.test/export/abc", 48
    ),
    "account_deletion_confirmation": lambda: build_account_deletion_confirmation_email(
        "https://rs.test/delete?t=1"
    ),
    "mfa_security_notice": lambda: build_mfa_security_notice_email(
        title="אימות דו-שלבי הופעל",
        message="הופעל אימות דו-שלבי בחשבונך.",
        occurred_at="21/11/2026 10:00 (שעון ישראל)",
        ip="1.2.3.4",
    ),
    "mfa_security_notice_no_ip": lambda: build_mfa_security_notice_email(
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
    # A placeholder, as docs/ses-review/render_samples.py uses: a real token is an
    # HMAC under the test JWT key, which scanners flag as a secret and which would
    # tie the snapshots to that key. The real round trip is tested below.
    monkeypatch.setattr(
        email_module,
        "unsubscribe_page_url",
        lambda profile_id: (
            f"https://rs.test/unsubscribe?token=SNAPSHOT-TOKEN-{profile_id}"
        ),
    )


@pytest.mark.parametrize("name", sorted(SNAPSHOT_CASES))
def test_html_matches_snapshot(name, frozen_layout):
    """Every email renders to exactly the bytes stored in snapshots/html/."""
    html = SNAPSHOT_CASES[name]().html
    path = SNAPSHOT_DIR / f"{name}.html"
    if os.environ.get("UPDATE_SNAPSHOTS"):
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(html, encoding="utf-8")
    assert html == path.read_text(encoding="utf-8")


@pytest.mark.parametrize("name", sorted(SNAPSHOT_CASES))
def test_subject_and_text_match_snapshot(name, frozen_layout):
    """The sent subject and plain text, from the same blocks as the HTML."""
    email = SNAPSHOT_CASES[name]()
    got = f"Subject: {email.subject}\n\n{email.text}\n"
    path = SNAPSHOT_DIR.parent / "text" / f"{name}.txt"
    if os.environ.get("UPDATE_SNAPSHOTS"):
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(got, encoding="utf-8")
    assert got == path.read_text(encoding="utf-8")


_HR_STYLE = re.compile(r'<div class="hr" style="([^"]*)"')
# Declarations that set the top border; the last one in a style attribute wins.
_TOP_BORDER = {"border", "border-top", "border-width", "border-style"}


@pytest.mark.parametrize("name", sorted(SNAPSHOT_CASES))
def test_every_divider_draws_its_line_after_inlining(name, frozen_layout):
    """The last top-border declaration of each inlined .hr is a visible
    border-top: a `border:0` after it erased every divider (#1362)."""
    styles = _HR_STYLE.findall(SNAPSHOT_CASES[name]().html)
    assert styles, "every email has at least the footer divider"
    for style in styles:
        decls = [d.split(":", 1) for d in style.split(";") if ":" in d]
        top = [(p.strip(), v.strip()) for p, v in decls if p.strip() in _TOP_BORDER]
        assert top, style
        prop, value = top[-1]
        assert prop == "border-top", style
        assert re.fullmatch(r"1px solid #[0-9A-Fa-f]{3,6}", value), style


def test_build_invite_email_contains_url():
    url = "https://example.com/register?token=abc123"
    email = build_invite_email(url)
    html = email.html
    assert url in html
    assert "RS" in html
    assert 'dir="rtl"' in html


def test_build_invite_email_with_contact_name():
    email = build_invite_email("https://example.com", contact_name="ישראל")
    html = email.html
    assert "ישראל" in html


def test_build_approval_email_contains_company_and_url():
    url = "https://example.com/activate?token=xyz"
    email = build_approval_email("חברת בדיקה", url)
    html = email.html
    assert "חברת בדיקה" in html
    assert url in html
    assert 'dir="rtl"' in html


def test_build_admin_application_digest_email_lists_jobs_and_overflow():
    email = build_admin_application_digest_email(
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

    html = email.html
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


def test_build_mfa_security_notice_email_escapes_and_shows_ip():
    email = build_mfa_security_notice_email(
        title="כותרת", message="<b>x</b>", occurred_at="21/11/2026 10:00", ip="1.2.3.4"
    )
    html = email.html
    assert 'dir="rtl"' in html and "כותרת" in html
    assert "&lt;b&gt;x&lt;/b&gt;" in html
    assert "21/11/2026 10:00" in html and "1.2.3.4" in html


# ---------------------------------------------------------------------------
# Status-email opt-out (#1287)
# ---------------------------------------------------------------------------


@pytest.mark.parametrize("type_id", ["application_rejection", "job_closed_candidate"])
def test_an_opt_out_email_never_renders_without_its_way_out(type_id):
    with pytest.raises(ValueError, match="unsubscribe_profile_id"):
        email_module.render_email(type_id, {"name": "דנה", "job": "מפתח"})


@pytest.mark.parametrize("type_id", ["application_rejection", "job_closed_candidate"])
def test_an_opt_out_email_carries_the_link_and_one_click_headers(
    type_id, frozen_layout
):
    email = email_module.render_email(
        type_id, {"name": "דנה", "job": "מפתח"}, unsubscribe_profile_id=42
    )

    page = "https://rs.test/unsubscribe?token=SNAPSHOT-TOKEN-42"
    assert page in email.html
    assert page in email.text
    assert email.headers["List-Unsubscribe"].startswith(
        "<https://rs.test/api/email/unsubscribe?token=42."
    )
    assert email.headers["List-Unsubscribe-Post"] == "List-Unsubscribe=One-Click"
    assert email.as_message()["headers"] == email.headers
    validate_headers(email.headers)  # what the outbox and the send accept


def test_a_stored_template_cannot_drop_the_unsubscribe_line(frozen_layout):
    """The line is in the locked footer, outside the blocks a template replaces."""
    custom = EmailBlocks(subject="s", preheader="p", blocks=(Para("רק זה"),))
    email = email_module.render_email(
        "application_rejection", {}, blocks=custom, unsubscribe_profile_id=42
    )

    assert email_module.UNSUBSCRIBE_LINK_TEXT in email.html
    assert "/unsubscribe?token=SNAPSHOT-TOKEN-42" in email.text


@pytest.mark.parametrize(
    "build",
    [
        lambda: build_application_received_email("דנה", "מפתח"),
        # A company's own posting (#1343): essential business mail.
        lambda: build_job_approved_email("מפתח", "חיפה", "https://rs.test/j"),
        lambda: build_job_rejected_email("מפתח", "חיפה", "https://rs.test/j"),
    ],
)
def test_an_essential_email_has_no_unsubscribe(build, frozen_layout):
    email = build()

    assert "unsubscribe" not in email.html
    assert "unsubscribe" not in email.text
    assert email.headers == {}


# A signed unsubscribe token as the app makes them: "<id>.<22 base64url chars>".
_REAL_TOKEN = re.compile(r"token=\d+\.[A-Za-z0-9_-]{22}(?![A-Za-z0-9_-])")


def test_no_snapshot_commits_a_signed_token():
    """Snapshots use a placeholder: a real-format MAC reads as a leaked secret
    to scanners, and would tie the files to the test JWT key (review of #1342)."""
    offenders = [
        path.name
        for path in SNAPSHOT_DIR.parent.rglob("*")
        if path.is_file() and _REAL_TOKEN.search(path.read_text(encoding="utf-8"))
    ]
    assert offenders == []


def test_the_footer_link_carries_a_token_that_opens_its_profile(monkeypatch):
    """The real round trip, outside the snapshots: link token -> profile id."""
    monkeypatch.setattr(email_module._settings, "frontend_base_url", "https://rs.test")
    email = build_application_rejection_email("דנה", "מפתח", 42)

    [token] = re.findall(r"https://rs\.test/unsubscribe\?token=([^\s\"]+)", email.text)
    assert profile_id_from_token(token) == 42
    assert f"token={token}" in email.html
