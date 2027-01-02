"""Tests for the search snippet (services/admin/_candidate_list_match.py)."""

from rs_shared.services.admin._candidate_list_match import (
    cut_snippet as _snippet,
)


def test_snippet_is_bounded_one_line_and_never_starts_on_a_point():
    text = ("א" * 200) + "\n" + "מנהל  אחזקה" + ("ב" * 200)
    snippet = _snippet(text, "מנהל אחזקה")
    assert snippet is not None
    assert "\n" not in snippet and "  " not in snippet
    assert len(snippet) <= 1 + 30 + len("מנהל אחזקה") + 60 + 1
    assert "מנהל אחזקה" in snippet

    # A hit near the start has no leading ellipsis; a short text has neither.
    assert _snippet("אחזקה בלבד", "אחזקה") == "אחזקה בלבד"
    assert _snippet("abc", "zzz") is None

    pointed = "x" * 29 + "שָ" + "לום" + "y" * 100 + "HIT"
    assert not (_snippet(pointed, "HIT") or "").lstrip("…").startswith("ָ")
    long_hit = _snippet("q" * 500, "q" * 300)
    assert long_hit is not None and len(long_hit) <= 1 + 80 + 60 + 1 + 30
