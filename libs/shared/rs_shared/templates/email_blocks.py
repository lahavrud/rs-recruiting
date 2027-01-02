# ruff: noqa: E501
"""Structured email content: blocks, defined once, rendered to HTML and text.

An email is ``EmailBlocks``: a subject, a preheader and an ordered tuple of
blocks. ``render_html`` turns the blocks into the HTML that goes inside the
base layout; ``render_text`` turns the same blocks into the plain-text part, so
no wording lives twice.

Text in a block is a template with ``{field}`` placeholders. A field may carry
an HTML emphasis, ``{job:strong}`` or ``{company:copper}`` (text ignores it).
Field values are escaped at render; the literal text is ours. A ``\\n`` in a
template is a source line wrap: HTML keeps it as a wrap, text joins with a
space. Placeholders are strict: an unknown field or style raises ``KeyError``.

Locked parts stay out of anything an admin may edit later: the logo and the
footer (jobs, about and support links) live in ``_base.html``, and the blocks here
that carry links or layout (button, rule, details, support line) are
``locked``. Only the subject, preheader and the text of heading/paragraph/
sign-off blocks are editable, and only the placeholders an ``EmailType``
allows.
"""

import re
from collections.abc import Mapping
from dataclasses import dataclass
from typing import Any

from markupsafe import Markup, escape

SANS = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif"

_FIELD = re.compile(r"\{(\w+)(?::(\w+))?\}")
_STYLES = {None, "strong", "copper"}


def _style(m: re.Match[str]) -> str | None:
    style = m.group(2)
    if style not in _STYLES:
        raise KeyError(f"unknown style {style!r} in {m.group(0)}")
    return style


# tone -> (css class, font-size, line-height, palette colour)
_TONES = {
    "body": ("thi", "14px", "1.7", "c_text"),
    "body_muted": ("thi", "14px", "1.7", "c_muted"),
    "aside": ("tmi", "14px", "1.7", "c_muted"),
    "sign": ("tmi", "13px", "1.7", "c_muted"),
    "note": ("tmi", "12px", "1.6", "c_muted"),
    "fine": ("tlo", "12px", "1.6", "c_low"),
}


@dataclass(frozen=True)
class Heading:
    text: str
    margin: str = "0 0 20px"
    locked: bool = False


@dataclass(frozen=True)
class Para:
    text: str
    tone: str = "body"
    margin: str = "0 0 14px"
    # Render only when this field is non-empty.
    when: str | None = None
    # Separator to the next block when it is not a blank line.
    sep: str = "\n\n"
    # Whitespace around the text, kept as the original templates had it, so
    # the HTML stays byte-identical: "block" (indented lines), "flow" (wraps
    # become two spaces, no indent) or "tight" (closing tag on the text line).
    layout: str = "block"
    locked: bool = False


@dataclass(frozen=True)
class SignOff:
    """The closing "בברכה," lines."""

    margin: str = "0 0 20px"
    locked: bool = False


@dataclass(frozen=True)
class Rule:
    margin: str = "28px 0"
    locked: bool = True


@dataclass(frozen=True)
class Button:
    label: str
    url: str  # name of the field holding the link
    margin: str | None = "28px 0"
    wide: bool = True
    centered: bool = True
    locked: bool = True


@dataclass(frozen=True)
class LinkLine:
    """A small underlined link on its own line."""

    label: str
    url: str
    locked: bool = True


@dataclass(frozen=True)
class NumberedList:
    items: tuple[str, ...]
    locked: bool = False


@dataclass(frozen=True)
class Details:
    """Label/value rows. A row is (label, value template, "title" | "")."""

    rows: tuple[tuple[str, str, str], ...]
    margin: str = "0 0 28px"
    locked: bool = True


@dataclass(frozen=True)
class SupportLine:
    """The "write to us" line with the configured support address (locked)."""

    text: str
    locked: bool = True


@dataclass(frozen=True)
class DigestJobs:
    """The admin digest's job list; reads the ``jobs`` and ``others`` fields."""

    locked: bool = True


Block = (
    Heading
    | Para
    | SignOff
    | Rule
    | Button
    | LinkLine
    | NumberedList
    | Details
    | SupportLine
    | DigestJobs
)


@dataclass(frozen=True)
class EmailBlocks:
    """What an email is made of; a stored template will supply this shape."""

    subject: str
    preheader: str
    blocks: tuple[Block, ...]


@dataclass(frozen=True)
class EmailType:
    """One kind of email: its built-in blocks, and what may be customised."""

    id: str
    default: EmailBlocks
    # Candidate- and company-facing mail an admin will be able to reword.
    editable: bool
    # The placeholders customised text may use. Other fields (links, ids) are
    # only ever read by locked blocks.
    fields: tuple[str, ...]
    # The opt-out group a recipient can stop (``STATUS_UPDATES``), or None
    # for an essential email. An opt-out email carries a locked unsubscribe
    # line in the footer and the RFC 8058 List-Unsubscribe headers.
    opt_out: str | None = None


# The candidate status emails a candidate can stop (#1287): sent when RS
# decides, about their own application. Everything else is essential.
STATUS_UPDATES = "status_updates"


# ---------------------------------------------------------------------------
# Placeholders
# ---------------------------------------------------------------------------


def _lite(text: str) -> str:
    """Escape markup in our own literal text, leaving quotes alone."""
    return text.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


def _emph(value: Markup, style: str | None, c: Mapping[str, str]) -> Markup:
    if style == "strong":
        return Markup("<strong>{}</strong>").format(value)
    if style == "copper":
        return Markup('<span style="color:{};font-weight:500;">{}</span>').format(
            c["c_copper"], value
        )
    return value


def _html(text: str, fields: Mapping[str, Any], c: Mapping[str, str]) -> Markup:
    out = Markup("")
    pos = 0
    for m in _FIELD.finditer(text):
        out += Markup(_lite(text[pos : m.start()]).replace("\n", "\n  "))
        out += _emph(escape(fields[m.group(1)]), _style(m), c)
        pos = m.end()
    return out + Markup(_lite(text[pos:]).replace("\n", "\n  "))


def _plain(text: str, fields: Mapping[str, Any]) -> str:
    """Placeholders filled, source line wraps joined with a space."""
    out = []
    pos = 0
    for m in _FIELD.finditer(text):
        out.append(text[pos : m.start()].replace("\n", " "))
        out.append(str(fields[m.group(1)]))
        _style(m)
        pos = m.end()
    out.append(text[pos:].replace("\n", " "))
    return "".join(out)


def fill(text: str, fields: Mapping[str, Any]) -> str:
    """A subject or preheader: placeholders filled, no markup."""
    return _plain(text, fields)


# ---------------------------------------------------------------------------
# HTML
# ---------------------------------------------------------------------------


def _para(
    cls: str,
    size: str,
    lh: str,
    color: str,
    margin: str,
    inner: Markup,
    layout: str = "block",
) -> str:
    if layout == "flow":
        inner = Markup(inner.replace("\n  ", "  "))
        text = f"\n{inner}\n</p>"
    elif layout == "tight":
        text = f"\n  {inner}</p>"
    else:
        text = f"\n  {inner}\n</p>"
    return (
        f'<p class="{cls}"\n'
        f'   style="margin:{margin};font-size:{size};line-height:{lh};color:{color};\n'
        f'          font-family:{SANS};">'
        f"{text}"
    )


def _button(b: Button, f: Mapping[str, Any], c: Mapping[str, str]) -> str:
    width = ' width="100%"' if b.wide else ""
    style = f' style="margin:{b.margin};"' if b.margin else ""
    align = ' align="center"' if b.centered else ""
    return (
        f'<table cellpadding="0" cellspacing="0" role="presentation"{width}{style}>\n'
        f"  <tr>\n    <td{align}>\n"
        f'      <a href="{escape(f[b.url])}" target="_blank"\n'
        f'         style="display:inline-block;background:{c["c_copper"]};'
        f"color:{c['c_copper_text']};\n"
        "                text-decoration:none;font-family:Arial,sans-serif;\n"
        "                font-size:13px;font-weight:700;letter-spacing:1px;\n"
        '                padding:16px 36px;border-radius:4px;">\n'
        f"        {_lite(b.label)}\n"
        "      </a>\n    </td>\n  </tr>\n</table>"
    )


def _numbered(b: NumberedList, f: Mapping[str, Any], c: Mapping[str, str]) -> str:
    rows = []
    for i, item in enumerate(b.items, 1):
        border = f"border-bottom:1px solid {c['c_border']};" if i < len(b.items) else ""
        rows.append(
            f'  <tr>\n    <td style="padding:10px 0;{border}">\n'
            f'      <p class="thi" style="margin:0;font-size:14px;line-height:1.6;'
            f'color:{c["c_text"]};font-family:{SANS};">\n'
            f'        <span style="color:{c["c_copper"]};font-weight:700;">'
            f"{i:02d} &nbsp;</span>{_html(item, f, c)}\n"
            "      </p>\n    </td>\n  </tr>"
        )
    return (
        '<table cellpadding="0" cellspacing="0" role="presentation" width="100%" '
        'style="margin:0 0 20px;">\n' + "\n".join(rows) + "\n</table>"
    )


def _details(b: Details, f: Mapping[str, Any], c: Mapping[str, str]) -> str:
    rows = []
    for i, (label, value, kind) in enumerate(b.rows):
        last = i == len(b.rows) - 1
        border = "" if last else f"border-bottom:1px solid {c['c_border']};"
        size = (
            "font-size:15px;font-weight:600;" if kind == "title" else "font-size:14px;"
        )
        inner = _html(value, f, c)
        body = f"\n        {inner}\n      " if ":copper" in value else str(inner)
        rows.append(
            f'  <tr>\n    <td style="padding:8px 0;{border}">\n'
            f'      <p class="tmi" style="margin:0;font-size:12px;color:{c["c_muted"]};'
            f'font-family:Arial,sans-serif;">{_lite(label)}</p>\n'
            f'      <p class="thi" style="margin:4px 0 0;{size}color:{c["c_text"]};'
            f'font-family:{SANS};">{body}</p>\n'
            "    </td>\n  </tr>"
        )
    return (
        '<table cellpadding="0" cellspacing="0" role="presentation" width="100%" '
        f'style="margin:{b.margin};">\n' + "\n".join(rows) + "\n</table>"
    )


def _digest(f: Mapping[str, Any], c: Mapping[str, str]) -> str:
    jobs = f["jobs"]
    others = f.get("others")
    rows = []
    for i, job in enumerate(jobs):
        border = (
            "" if i == len(jobs) - 1 else f"border-bottom:1px solid {c['c_border']};"
        )
        applicants = "".join(
            f'      <p class="thi" style="margin:6px 0 0;font-size:14px;'
            f'color:{c["c_text"]};font-family:{SANS};">\n'
            f"        {escape(a['name'])}\n"
            + (
                f'        <span class="tmi" style="color:{c["c_muted"]};font-size:12px;'
                f'font-family:Arial,sans-serif;">— {escape(a["status_label"])}</span>\n'
                if a.get("status_label")
                else ""
            )
            + "      </p>\n"
            for a in job["applicants"]
        )
        more = (
            f'      <p class="tmi" style="margin:6px 0 0;font-size:13px;'
            f'color:{c["c_muted"]};font-family:Arial,sans-serif;">\n'
            f"        ועוד {escape(job['more'])}\n      </p>\n"
            if job.get("more")
            else ""
        )
        rows.append(
            f'  <tr>\n    <td style="padding:12px 0;{border}">\n'
            f'      <p class="thi" style="margin:0;font-size:15px;color:{c["c_text"]};'
            f'font-family:{SANS};">\n'
            f'        <a href="{escape(job["url"])}" target="_blank"\n'
            f'           style="color:{c["c_text"]};text-decoration:underline;">'
            f"<strong>{escape(job['title'])}</strong></a> ·\n"
            f'        <span style="color:{c["c_copper"]};font-weight:500;">'
            f"{escape(job['company_name'])}</span>\n"
            f'        <span class="tmi" style="color:{c["c_muted"]};font-size:13px;">'
            f"({escape(job['count'])})</span>\n"
            f"      </p>\n{applicants}{more}"
            "    </td>\n  </tr>"
        )
    if others:
        rows.append(
            f'  <tr>\n    <td style="padding:12px 0;border-top:1px solid {c["c_border"]};">\n'
            f'      <p class="tmi" style="margin:0;font-size:14px;color:{c["c_muted"]};'
            f'font-family:{SANS};">\n        {escape(others)}\n      </p>\n'
            "    </td>\n  </tr>"
        )
    return (
        '<table cellpadding="0" cellspacing="0" role="presentation" width="100%" '
        'style="margin:0 0 28px;">\n' + "\n".join(rows) + "\n</table>"
    )


def _block_html(b: Block, f: Mapping[str, Any], c: Mapping[str, str]) -> str:
    match b:
        case Heading():
            return (
                f'<h2 class="thi"\n    style="margin:{b.margin};font-size:22px;'
                f"font-weight:300;line-height:1.3;\n           color:{c['c_text']};"
                f'font-family:{SANS};">\n  {_html(b.text, f, c)}\n</h2>'
            )
        case Para():
            cls, size, lh, color = _TONES[b.tone]
            return _para(
                cls, size, lh, c[color], b.margin, _html(b.text, f, c), b.layout
            )
        case SignOff():
            return _para(
                "tmi",
                "13px",
                "1.7",
                c["c_muted"],
                b.margin,
                Markup("בברכה,<br>\n  צוות RS Recruiting"),
            )
        case Rule():
            # No `border:0` reset: premailer merges the `.hr` class rule first,
            # so a reset here lands after `border-top` and erases the line (#1362).
            return (
                f'<div class="hr" style="border-top:1px solid '
                f'{c["c_border"]};margin:{b.margin};"></div>'
            )
        case Button():
            return _button(b, f, c)
        case LinkLine():
            return _para(
                "tmi",
                "12px",
                "1.6",
                c["c_muted"],
                "0",
                Markup(
                    '<a href="{}"\n     style="color:{};text-decoration:underline;">{}</a>'
                ).format(f[b.url], c["c_muted"], b.label),
            )
        case NumberedList():
            return _numbered(b, f, c)
        case Details():
            return _details(b, f, c)
        case SupportLine():
            email = escape(c["footer_support_email"])
            return _para(
                "tlo",
                "12px",
                "1.6",
                c["c_low"],
                "0",
                Markup(
                    "{}\n  "
                    '<a href="mailto:{}"\n'
                    '     style="color:{};text-decoration:none;">{}</a>'
                ).format(_lite(b.text), email, c["c_copper"], email),
            )
        case DigestJobs():
            return _digest(f, c)
    raise TypeError(b)  # pragma: no cover


def _skipped(b: Block, f: Mapping[str, Any]) -> bool:
    return isinstance(b, Para) and b.when is not None and not f.get(b.when)


def render_html(
    blocks: tuple[Block, ...], fields: Mapping[str, Any], palette: Mapping[str, str]
) -> Markup:
    """The blocks as the content that goes inside the base layout."""
    out = []
    for b in blocks:
        if _skipped(b, fields):
            out.append("\n")
            continue
        out.append(_block_html(b, fields, palette))
        out.append(b.sep if isinstance(b, Para) else "\n\n")
    if out and out[-1] != "\n":
        out[-1] = "\n"
    return Markup("".join(out))


# ---------------------------------------------------------------------------
# Plain text
# ---------------------------------------------------------------------------


def _digest_text(f: Mapping[str, Any]) -> str:
    lines: list[str] = []
    for job in f["jobs"]:
        lines.append(f"{job['title']} ({job['company_name']}) — {job['count']}")
        lines.append(f"  {job['url']}")
        lines.extend(
            f"  • {a['name']} — {a['status_label']}"
            if a.get("status_label")
            else f"  • {a['name']}"
            for a in job["applicants"]
        )
        if job.get("more"):
            lines.append(f"  ועוד {job['more']}")
        lines.append("")
    if f.get("others"):
        lines.extend([f["others"], ""])
    return "\n".join(lines).rstrip("\n")


def _block_text(b: Block, f: Mapping[str, Any]) -> str | None:
    match b:
        case Heading() | Para():
            return _plain(b.text, f)
        case SignOff():
            return "בברכה,\nצוות RS Recruiting"
        case Rule():
            return None
        case Button() | LinkLine():
            return f"{b.label}:\n{f[b.url]}"
        case NumberedList():
            return "\n".join(f"{i}. {_plain(t, f)}" for i, t in enumerate(b.items, 1))
        case Details():
            return "\n".join(f"{label}: {_plain(v, f)}" for label, v, _ in b.rows)
        case SupportLine():
            return f"{b.text} {f['support_email']}"
        case DigestJobs():
            return _digest_text(f)
    raise TypeError(b)  # pragma: no cover


def render_text(blocks: tuple[Block, ...], fields: Mapping[str, Any]) -> str:
    """The same blocks as plain text: one paragraph per block.

    A closing line with the support address is added unless the text already
    carries it (the HTML has it in the locked footer, which text has no copy of).
    """
    parts = []
    for b in blocks:
        if _skipped(b, fields):
            continue
        part = _block_text(b, fields)
        if part is not None:
            parts.append(part)
    text = "\n\n".join(parts)
    support = fields.get("support_email")
    if support and support not in text:
        text += f"\n\nלשאלות ופניות: {support}"
    return text
