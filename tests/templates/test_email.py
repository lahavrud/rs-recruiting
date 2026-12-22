"""Tests for HTML email template builders."""

from rs_shared.templates.email import (
    build_admin_application_digest_html,
    build_approval_html,
    build_invite_html,
    build_mfa_security_notice_html,
)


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
