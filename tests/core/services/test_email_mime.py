"""Tests for the MIME message the providers send (``email_mime``)."""

import email

import pytest

from rs_shared.core.services.email_mime import build_mime_message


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


@pytest.mark.parametrize("name", ["From", "to", "Reply-To", "Subject", "Bcc"])
def test_a_header_the_builder_sets_cannot_be_replaced(name):
    with pytest.raises(ValueError, match="set by the message builder"):
        _build(headers={name: "attacker@example.com"})


@pytest.mark.parametrize("value", ["a\r\nBcc: x@example.com", "a\nb"])
def test_a_header_value_with_a_line_break_is_refused(value):
    with pytest.raises(ValueError, match="line break"):
        _build(headers={"X-Test": value})


def test_attachments_and_html_are_kept():
    msg = build_mime_message(
        "noreply@example.com",
        ["a@example.com"],
        "s",
        "text",
        "<p>html</p>",
        [("c.pdf", b"%PDF", "application/pdf")],
        headers={"X-Test": "1"},
    )

    parts = [p.get_content_type() for p in msg.walk()]
    assert "text/plain" in parts and "text/html" in parts
    assert [p.get_filename() for p in msg.walk() if p.get_filename()] == ["c.pdf"]
    assert msg["X-Test"] == "1"
