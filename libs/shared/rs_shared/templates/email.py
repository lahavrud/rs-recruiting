"""Transactional email builder — blocks, one Jinja2 base layout, premailer.

An email's content is ``EmailBlocks`` (see ``email_blocks``): ``render_email``
turns one into the subject, the HTML and the plain text, so no wording lives
twice. The HTML goes inside ``emails/_base.html`` (the locked logo, footer and
legal links); premailer inlines its <style> block into each element for broad
email-client compatibility, keeping the @media (dark/light) rules in a
retained <style> tag.

Each ``build_*_email`` takes the typed data of one email type and returns a
``RenderedEmail``; its ``as_message()`` is what ``queue_email`` takes. Every
builder renders the type's built-in blocks unless given ``blocks=``, which is
how a stored template will be used.
"""

import base64
import logging
from collections.abc import Mapping
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from jinja2 import Environment, FileSystemLoader, select_autoescape
from markupsafe import Markup
from premailer import transform as _premailer_transform

from rs_shared.core.infrastructure.config import settings as _settings
from rs_shared.core.services.email_optout import (
    unsubscribe_headers,
    unsubscribe_page_url,
)
from rs_shared.templates.email_blocks import (
    EmailBlocks,
    fill,
    render_html,
    render_text,
)
from rs_shared.templates.email_types import EMAIL_TYPES

# ---------------------------------------------------------------------------
# Jinja2 environment
# ---------------------------------------------------------------------------

_TEMPLATES_DIR = Path(__file__).parent / "emails"

_env = Environment(
    loader=FileSystemLoader(str(_TEMPLATES_DIR)),
    autoescape=select_autoescape(["html"]),
    trim_blocks=True,
    lstrip_blocks=True,
)


_LOGO_PATH = Path(__file__).parent.parent / "assets" / "rs-logo-email.png"


def _logo_src() -> str | None:
    """Return logo src — URL in production, base64 PNG for local dev (Mailpit)."""
    if _settings.logo_public_url:
        return _settings.logo_public_url
    if _LOGO_PATH.exists():
        encoded = base64.b64encode(_LOGO_PATH.read_bytes()).decode()
        return f"data:image/png;base64,{encoded}"
    return None


# ---------------------------------------------------------------------------
# Renderer
# ---------------------------------------------------------------------------


# ---------------------------------------------------------------------------
# Design tokens — single source of truth for all email colors
# ---------------------------------------------------------------------------


def _load_frontend_tokens() -> dict[str, str]:
    """Parse CSS custom properties from frontend/src/index.css @theme block.

    Returns a dict of token name → hex value, e.g. {"copper": "#B87333"}.
    Falls back to hard-coded defaults if the file is not found (CI / missing
    frontend checkout), so email rendering never fails due to a missing asset.
    """
    import re

    _FALLBACK = {
        "canvas": "#F7F5F1",
        "surface": "#FDFCFA",
        "subtle": "#EFEBE4",
        "ink": "#1C1917",
        "ink-2": "#57534E",
        "ink-3": "#A8A29E",
        "line": "#E7E2DA",
        "line-2": "#CEC6BB",
        "copper": "#B87333",
    }
    # This module lives at <root>/libs/shared/rs_shared/templates/email.py, so
    # the repo root is four parents up (templates→rs_shared→shared→libs→root).
    css_path = Path(__file__).parents[4] / "frontend" / "src" / "index.css"
    if not css_path.exists():
        return _FALLBACK
    css = css_path.read_text()
    tokens: dict[str, str] = {}
    for m in re.finditer(r"--color-([\w-]+):\s*(#[0-9A-Fa-f]{3,6})", css):
        tokens[m.group(1)] = m.group(2)
    return tokens if tokens else _FALLBACK


def _build_palette() -> dict[str, str]:
    """Map frontend design tokens to email palette variables."""
    t = _load_frontend_tokens()
    return {
        # Surfaces
        "c_outer": t.get("subtle", "#EFEBE4"),
        "c_card": t.get("surface", "#FDFCFA"),
        "c_header": t.get("canvas", "#F7F5F1"),
        "c_footer_bg": t.get("canvas", "#F7F5F1"),
        # Borders
        "c_border": t.get("line", "#E7E2DA"),
        "c_border_card": t.get("line-2", "#CEC6BB"),
        # Text
        "c_text": t.get("ink", "#1C1917"),
        "c_muted": t.get("ink-2", "#57534E"),
        "c_low": t.get("ink-3", "#A8A29E"),
        "c_label": t.get("ink-2", "#57534E"),
        "c_footer_link": t.get("ink-3", "#A8A29E"),
        "c_footer_legal": t.get("ink-3", "#A8A29E"),
        "c_sep": t.get("line-2", "#CEC6BB"),
        # Brand
        "c_copper": t.get("copper", "#B87333"),
        "c_copper_text": "#ffffff",
    }


PALETTE = _build_palette()


def _base_ctx() -> dict:
    """Shared context injected into every template render."""
    from datetime import datetime

    base_url = _settings.frontend_base_url.rstrip("/")
    return {
        "logo_src": _logo_src(),
        "footer_jobs_url": f"{base_url}/jobs",
        "footer_about_url": f"{base_url}/about",
        "footer_support_email": _settings.support_email,
        "footer_year": datetime.now().year,
        **PALETTE,
    }


# The locked unsubscribe line of an opt-out email (footer and plain text).
# Outside the blocks, so a stored template can't remove it (settings-plan §5).
UNSUBSCRIBE_PROMPT = "לא מעוניינים לקבל עדכונים על מועמדויות באימייל?"
UNSUBSCRIBE_LINK_TEXT = "להפסקת העדכונים"


def _render(
    *,
    subject: str,
    preheader: str,
    content_html: Markup,
    unsubscribe_url: str | None = None,
) -> str:
    ctx = _base_ctx()
    ctx.update(subject=subject, preheader=preheader, content_html=content_html)
    if unsubscribe_url:
        ctx.update(
            footer_unsubscribe_url=unsubscribe_url,
            footer_unsubscribe_prompt=UNSUBSCRIBE_PROMPT,
            footer_unsubscribe_link=UNSUBSCRIBE_LINK_TEXT,
        )
    html = _env.get_template("_base.html").render(**ctx)
    return _premailer_transform(
        html,
        keep_style_tags=True,
        remove_classes=False,
        strip_important=False,
        disable_validation=True,
        cssutils_logging_level=logging.CRITICAL,
    )


# ---------------------------------------------------------------------------
# Rendering
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class RenderedEmail:
    """One email as sent: subject, plain text and HTML, from the same blocks.

    ``type_id`` is the ``EMAIL_TYPES`` key, stored on the outbox row.
    ``headers`` are extra message headers for this email only.
    """

    subject: str
    text: str
    html: str
    type_id: str | None = None
    headers: Mapping[str, str] = field(default_factory=dict)

    def as_message(self) -> dict[str, Any]:
        """The keyword arguments ``queue_email`` takes (without ``to``)."""
        message: dict[str, Any] = {
            "subject": self.subject,
            "body": self.text,
            "html_body": self.html,
            "email_type": self.type_id,
        }
        if self.headers:
            message["headers"] = dict(self.headers)
        return message


def render_email(
    type_id: str,
    fields: Mapping[str, Any],
    *,
    blocks: EmailBlocks | None = None,
    unsubscribe_profile_id: int | None = None,
) -> RenderedEmail:
    """Render email type ``type_id`` with ``fields``.

    ``blocks`` replaces the type's built-in content (a stored template, later);
    the fields and locked layout stay the same.

    An opt-out type (``EmailType.opt_out``) needs ``unsubscribe_profile_id``,
    the recipient's ``CandidateProfile.id``: its link goes in the locked footer
    line and the plain text, and the RFC 8058 headers in ``headers``. Without
    it the render raises, so the email never goes out without its way out.
    """
    email_type = EMAIL_TYPES[type_id]
    blocks = blocks or email_type.default
    unsubscribe_url = None
    headers: dict[str, str] = {}
    if email_type.opt_out:
        if unsubscribe_profile_id is None:
            raise ValueError(f"{type_id} needs unsubscribe_profile_id")
        unsubscribe_url = unsubscribe_page_url(unsubscribe_profile_id)
        headers = unsubscribe_headers(unsubscribe_profile_id)
    ctx = _base_ctx()
    fields = {**fields, "support_email": ctx["footer_support_email"]}
    subject = fill(blocks.subject, fields)
    html = _render(
        subject=subject,
        preheader=fill(blocks.preheader, fields),
        content_html=render_html(blocks.blocks, fields, ctx),
        unsubscribe_url=unsubscribe_url,
    )
    text = render_text(blocks.blocks, fields)
    if unsubscribe_url:
        text += f"\n\n{UNSUBSCRIBE_PROMPT} {UNSUBSCRIBE_LINK_TEXT}: {unsubscribe_url}"
    return RenderedEmail(subject, text, html, type_id=type_id, headers=headers)


def build_invite_email(
    registration_url: str,
    contact_name: str | None = None,
    *,
    blocks: EmailBlocks | None = None,
) -> RenderedEmail:
    return render_email(
        "invite",
        {"registration_url": registration_url, "contact_name": contact_name or ""},
        blocks=blocks,
    )


def build_approval_email(
    company_name: str, activation_url: str, *, blocks: EmailBlocks | None = None
) -> RenderedEmail:
    return render_email(
        "approval",
        {"company": company_name, "activation_url": activation_url},
        blocks=blocks,
    )


def build_candidate_activation_email(
    activation_url: str, ttl_hours: int
) -> RenderedEmail:
    return render_email(
        "candidate_activation",
        {"activation_url": activation_url, "ttl_hours": ttl_hours},
    )


def build_candidate_welcome_email(
    jobs_url: str, profile_url: str, *, blocks: EmailBlocks | None = None
) -> RenderedEmail:
    return render_email(
        "candidate_welcome",
        {"jobs_url": jobs_url, "profile_url": profile_url},
        blocks=blocks,
    )


def build_rejection_email(
    company_name: str, *, blocks: EmailBlocks | None = None
) -> RenderedEmail:
    return render_email("rejection", {"company": company_name}, blocks=blocks)


def build_application_rejection_email(
    candidate_name: str,
    job_title: str,
    candidate_profile_id: int,
    *,
    blocks: EmailBlocks | None = None,
) -> RenderedEmail:
    return render_email(
        "application_rejection",
        {"name": candidate_name, "job": job_title},
        blocks=blocks,
        unsubscribe_profile_id=candidate_profile_id,
    )


def build_job_closed_candidate_email(
    candidate_name: str,
    job_title: str,
    candidate_profile_id: int,
    *,
    blocks: EmailBlocks | None = None,
) -> RenderedEmail:
    return render_email(
        "job_closed_candidate",
        {"name": candidate_name, "job": job_title},
        blocks=blocks,
        unsubscribe_profile_id=candidate_profile_id,
    )


def build_new_registration_email(
    company_name: str,
    company_id: str,
    address: str,
    contact_name: str,
    email: str,
    mobile: str,
    admin_url: str,
) -> RenderedEmail:
    return render_email(
        "new_registration",
        {
            "company": company_name,
            "company_id": company_id,
            "address": address,
            "contact_name": contact_name,
            "email": email,
            "mobile": mobile,
            "admin_url": admin_url,
        },
    )


def build_password_reset_email(reset_url: str) -> RenderedEmail:
    from rs_shared.services.auth.password_reset import _RESET_TOKEN_TTL

    ttl_minutes = int(_RESET_TOKEN_TTL.total_seconds() // 60)
    return render_email(
        "password_reset", {"reset_url": reset_url, "ttl_minutes": ttl_minutes}
    )


def build_new_job_email(
    job_title: str,
    company_name: str,
    location: str,
    job_id: int,
    admin_url: str,
) -> RenderedEmail:
    return render_email(
        "new_job",
        {
            "job": job_title,
            "company": company_name,
            "location": location,
            "job_id": job_id,
            "admin_url": admin_url,
        },
    )


def build_job_updated_email(
    job_title: str,
    company_name: str,
    location: str,
    job_id: int,
    status: str,
    admin_url: str,
) -> RenderedEmail:
    return render_email(
        "job_updated",
        {
            "job": job_title,
            "company": company_name,
            "location": location,
            "job_id": job_id,
            "status": status,
            "admin_url": admin_url,
        },
    )


def build_job_contact_email(
    job_title: str,
    company_name: str,
    admin_note: str,
    *,
    blocks: EmailBlocks | None = None,
) -> RenderedEmail:
    return render_email(
        "job_contact",
        {"job": job_title, "company": company_name, "note": admin_note},
        blocks=blocks,
    )


def build_job_approved_email(
    job_title: str, location: str, jobs_url: str
) -> RenderedEmail:
    return render_email(
        "job_approved",
        {"job": job_title, "location": location, "jobs_url": jobs_url},
    )


def build_job_rejected_email(
    job_title: str, location: str, jobs_url: str
) -> RenderedEmail:
    return render_email(
        "job_rejected",
        {"job": job_title, "location": location, "jobs_url": jobs_url},
    )


def build_application_received_email(
    candidate_name: str,
    job_title: str,
    *,
    blocks: EmailBlocks | None = None,
) -> RenderedEmail:
    return render_email(
        "application_received",
        {"name": candidate_name, "job": job_title},
        blocks=blocks,
    )


def build_admin_application_digest_email(
    total: int,
    jobs: list[dict],
    admin_url: str,
    others: str | None = None,
) -> RenderedEmail:
    """Daily admin digest. ``jobs``: dicts with title, url, company_name, count,
    applicants (``[{name, status_label}]``) and more (names not listed).
    ``others``: optional summary line for jobs not listed."""
    return render_email(
        "admin_application_digest",
        {
            "count": ("מועמדות חדשה אחת" if total == 1 else f"{total} מועמדויות חדשות"),
            "received": "התקבלה" if total == 1 else "התקבלו",
            "jobs": jobs,
            "others": others,
            "admin_url": admin_url,
        },
    )


def build_data_export_ready_email(download_url: str, ttl_hours: int) -> RenderedEmail:
    return render_email(
        "data_export_ready", {"download_url": download_url, "ttl_hours": ttl_hours}
    )


def build_account_deletion_confirmation_email(confirm_url: str) -> RenderedEmail:
    return render_email("account_deletion_confirmation", {"confirm_url": confirm_url})


def build_mfa_security_notice_email(
    *, title: str, message: str, occurred_at: str, ip: str | None
) -> RenderedEmail:
    return render_email(
        "mfa_security_notice",
        {
            "title": title,
            "message": message,
            "when": f"{occurred_at} · {ip}" if ip else occurred_at,
        },
    )
