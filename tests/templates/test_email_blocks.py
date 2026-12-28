"""Tests for the block model: placeholders, escaping, HTML and text rendering."""

import pytest

from rs_shared.templates.email import render_email
from rs_shared.templates.email_blocks import (
    Button,
    EmailBlocks,
    Heading,
    Para,
    Rule,
    SignOff,
    fill,
    render_html,
    render_text,
)

PALETTE = {
    "c_text": "#111",
    "c_muted": "#222",
    "c_low": "#333",
    "c_copper": "#b87333",
    "c_copper_text": "#fff",
    "c_border": "#ddd",
    "footer_support_email": "help@rs.test",
}


def test_text_fills_fields_and_joins_source_wraps():
    blocks = (Heading("שלום"), Para("היי {name},\nברוך הבא ל-{job:strong}."))
    text = render_text(blocks, {"name": "דנה", "job": "Dev"})
    assert text == "שלום\n\nהיי דנה, ברוך הבא ל-Dev."


def test_html_escapes_field_values_not_literals():
    html = render_html((Para("a & {name}"),), {"name": "<b>x</b>"}, PALETTE)
    assert "a &amp; &lt;b&gt;x&lt;/b&gt;" in html
    assert "<b>" not in html


def test_html_emphasis_wraps_the_escaped_value():
    html = render_html((Para("{c:copper}"),), {"c": "A&B"}, PALETTE)
    assert '<span style="color:#b87333;font-weight:500;">A&amp;B</span>' in html


def test_unknown_placeholder_raises():
    with pytest.raises(KeyError):
        render_text((Para("{missing}"),), {})
    with pytest.raises(KeyError):
        fill("{missing}", {})


def test_para_when_skips_in_html_and_text_when_field_empty():
    blocks = (Para("שלום {n},", when="n"), Para("גוף"))
    assert render_text(blocks, {"n": ""}) == "גוף"
    assert render_text(blocks, {"n": "דנה"}) == "שלום דנה,\n\nגוף"
    assert "שלום" not in render_html(blocks, {"n": ""}, PALETTE)


def test_button_is_a_link_in_html_and_label_url_in_text():
    blocks = (Button("לחצו", "url"),)
    fields = {"url": "https://x.test/?a=1&b=2"}
    assert 'href="https://x.test/?a=1&amp;b=2"' in render_html(blocks, fields, PALETTE)
    assert render_text(blocks, fields) == "לחצו: https://x.test/?a=1&b=2"


def test_rule_is_html_only_and_signoff_is_two_lines_in_text():
    blocks = (Rule(), SignOff())
    assert render_text(blocks, {}) == "בברכה,\nצוות RS Recruiting"
    assert "<br>" in render_html(blocks, {}, PALETTE)


def test_render_email_uses_given_blocks_in_place_of_the_default():
    custom = EmailBlocks(
        subject="נושא {name}",
        preheader="תצוגה {name}",
        blocks=(Heading("כותרת"), Para("טקסט חדש ל-{name}")),
    )
    email = render_email("rejection", {"name": "דנה"}, blocks=custom)
    assert email.subject == "נושא דנה"
    assert "טקסט חדש ל-דנה" in email.text
    assert "טקסט חדש ל-דנה" in email.html
    assert "<title>נושא דנה</title>" in email.html


def test_as_message_is_what_queue_email_takes():
    email = render_email("rejection", {"company": "Acme"})
    assert set(email.as_message()) == {"subject", "body", "html_body"}
    assert email.as_message()["body"] == email.text
