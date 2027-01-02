"""Tests for the MIME message the providers send (``email_mime``)."""

import email

import pytest
from aiosmtplib.email import extract_recipients, extract_sender

from rs_shared.core.infrastructure.config import settings
from rs_shared.core.services.email_mime import build_mime_message, validate_headers
from rs_shared.core.services.email_optout import unsubscribe_headers


def _build(**kwargs):
    return build_mime_message(
        "noreply@example.com",
        ["candidate@example.com"],
        "נושא",
        "גוף",
        "<p>גוף</p>",
        [],
        **kwargs,
    )


def test_reply_to_is_set_when_given():
    msg = _build(reply_to="support@example.com")

    assert msg["Reply-To"] == "support@example.com"


def test_no_reply_to_when_unset():
    assert _build()["Reply-To"] is None


def test_extra_headers_are_on_the_message():
    msg = _build(
        headers={
            "List-Unsubscribe": "<https://example.com/u?token=abc>",
            "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
        }
    )

    parsed = email.message_from_bytes(msg.as_bytes())
    assert parsed["List-Unsubscribe"] == "<https://example.com/u?token=abc>"
    assert parsed["List-Unsubscribe-Post"] == "List-Unsubscribe=One-Click"
    # The standard headers are still there, once each.
    assert parsed.get_all("From") == ["noreply@example.com"]
    assert parsed.get_all("To") == ["candidate@example.com"]


@pytest.mark.parametrize(
    "name",
    [
        # Set by the builder itself.
        "From",
        "to",
        "Reply-To",
        "Subject",
        "Bcc",
        "Content-Type",
        # aiosmtplib derives the SMTP envelope from these: Sender becomes
        # MAIL FROM, and Resent-* replace the recipients (review of #1341).
        "Sender",
        "Resent-To",
        "Resent-Date",
        "Resent-Sender",
        # Would duplicate or contradict the outer multipart's own headers.
        "Message-ID",
        "Date",
        "MIME-Version",
        "Content-Transfer-Encoding",
        # Not on the allowlist, however harmless it looks.
        "X-Test",
    ],
)
def test_only_allowlisted_headers_can_be_added(name):
    with pytest.raises(ValueError, match="not an allowed per-email header"):
        _build(headers={name: "x@example.com"})


def test_resent_headers_cannot_redirect_the_envelope():
    """The reproduced attack: Resent-To would send the email elsewhere."""
    with pytest.raises(ValueError):
        _build(
            headers={
                "Resent-Date": "Sat, 2 Jan 2027 10:00:00 +0000",
                "Resent-To": "other@example.com",
            }
        )


@pytest.mark.parametrize("name", ["List Unsubscribe", "List-Unsubscribe:", "", "Lïst"])
def test_an_invalid_header_name_is_refused(name):
    with pytest.raises(ValueError, match="not a valid header name"):
        _build(headers={name: "x"})


def test_allowed_names_pass_in_any_case():
    msg = _build(
        headers={
            "list-unsubscribe": "<https://example.com/u>",
            "LIST-UNSUBSCRIBE-POST": "List-Unsubscribe=One-Click",
        }
    )

    assert msg["List-Unsubscribe"] == "<https://example.com/u>"
    assert msg["List-Unsubscribe-Post"] == "List-Unsubscribe=One-Click"


@pytest.mark.parametrize("value", ["a\r\nBcc: x@example.com", "a\nb", "a\rb"])
def test_a_header_value_with_a_line_break_is_refused(value):
    with pytest.raises(ValueError, match="line break"):
        _build(headers={"List-Unsubscribe": value})


# Review of #1341, N5: each passed the old CR/LF-only check. \x0b, \x0c and
# \x1c are line breaks to str.splitlines, so the queued row failed at send
# with an email.errors header error, retried, then ended FAILED; \x00 and
# \x7f were written raw; \x85, NBSP, U+2028 and Hebrew were RFC 2047-encoded.
NON_ASCII_OR_CONTROL = [
    "\x00",
    "\x0b",
    "\x0c",
    "\x1c",
    "\x7f",
    "\x85",
    "\xa0",  # NBSP
    "\u2028",
    "א",
]


@pytest.mark.parametrize("char", NON_ASCII_OR_CONTROL)
def test_a_value_outside_printable_ascii_is_refused_when_queued(char):
    with pytest.raises(ValueError, match="outside printable ASCII"):
        validate_headers({"List-Unsubscribe": f"<https://example.com/u?t={char}x>"})


@pytest.mark.parametrize("char", NON_ASCII_OR_CONTROL)
def test_a_value_outside_printable_ascii_is_refused_at_send(char):
    """The send re-checks, for a row queued before the queue-time check."""
    with pytest.raises(ValueError, match="outside printable ASCII"):
        _build(headers={"List-Unsubscribe-Post": f"List-Unsubscribe=One{char}Click"})


@pytest.mark.parametrize(
    "value",
    [
        "List-Unsubscribe=One-Click",
        "<https://rs.test/api/email/unsubscribe?token=42.Ab-_9xYz%2E>",
        # Space and tab are allowed: RFC 5322 folding whitespace.
        "<https://a.test/u>, <https://b.test/u>",
        "<https://a.test/u>,\t<https://b.test/u>",
        "",
        "".join(chr(c) for c in range(0x20, 0x7F)),
    ],
)
def test_a_printable_ascii_value_is_accepted(value):
    validate_headers({"List-Unsubscribe": value})
    # And the send serialises it as is, not RFC 2047-encoded.
    parsed = email.message_from_bytes(
        _build(headers={"List-Unsubscribe": value}).as_bytes()
    )
    # (The parser drops the whitespace after the colon, a leading space too.)
    assert parsed["List-Unsubscribe"] == value.lstrip(" ")


@pytest.mark.parametrize("profile_id", [1, 42, 2_147_483_647])
def test_the_unsubscribe_headers_pass_the_check(monkeypatch, profile_id):
    """The only header producer today (RFC 8058 values are ASCII URIs)."""
    monkeypatch.setattr(settings, "frontend_base_url", "https://rs.test/")
    headers = unsubscribe_headers(profile_id)

    validate_headers(headers)
    parsed = email.message_from_bytes(_build(headers=headers).as_bytes())
    assert parsed["List-Unsubscribe"] == headers["List-Unsubscribe"]
    assert parsed["List-Unsubscribe-Post"] == "List-Unsubscribe=One-Click"


def test_allowed_headers_leave_the_smtp_envelope_alone():
    """aiosmtplib reads the envelope from the message: it must stay From/To."""
    msg = _build(
        headers={
            "List-Unsubscribe": "<https://example.com/u>",
            "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
        }
    )

    assert extract_sender(msg) == "noreply@example.com"
    assert extract_recipients(msg) == ["candidate@example.com"]


def test_validate_headers_accepts_none_and_empty():
    validate_headers(None)
    validate_headers({})


def test_attachments_and_html_are_kept():
    msg = build_mime_message(
        "noreply@example.com",
        ["a@example.com"],
        "s",
        "text",
        "<p>html</p>",
        [("c.pdf", b"%PDF", "application/pdf")],
        headers={"List-Unsubscribe": "<https://example.com/u>"},
    )

    parts = [p.get_content_type() for p in msg.walk()]
    assert "text/plain" in parts and "text/html" in parts
    assert [p.get_filename() for p in msg.walk() if p.get_filename()] == ["c.pdf"]
    assert msg["List-Unsubscribe"] == "<https://example.com/u>"
