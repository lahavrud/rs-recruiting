"""Tests for CV text extraction + job text rendering."""

import io
from unittest.mock import MagicMock, patch

from docx import Document

from rs_shared.core.services.cv_extraction import extract_text
from tests.conftest import make_docx_bomb


def _make_docx(text: str) -> bytes:
    doc = Document()
    for line in text.split("\n"):
        doc.add_paragraph(line)
    buf = io.BytesIO()
    doc.save(buf)
    return buf.getvalue()


# ---------------------------------------------------------------------------
# extract_text
# ---------------------------------------------------------------------------


def test_extract_text_docx_real_roundtrip():
    content = _make_docx("Python developer\nשלום עולם")
    out = extract_text(content, "docx")
    assert "Python developer" in out
    assert "שלום עולם" in out  # Hebrew preserved verbatim


def test_extract_text_ext_is_case_insensitive_and_dot_tolerant():
    content = _make_docx("hello world")
    assert extract_text(content, "DOCX") == "hello world"
    assert extract_text(content, ".docx") == "hello world"


def test_extract_text_collapses_whitespace():
    page = MagicMock()
    page.extract_text.return_value = "Resume   text\n\n  here"
    reader = MagicMock()
    reader.pages = [page]
    with patch("rs_shared.core.services.cv_extraction.PdfReader", return_value=reader):
        assert extract_text(b"%PDF-fake", "pdf") == "Resume text here"


def test_extract_text_strips_nul_bytes():
    # Some PDFs' font encodings make pypdf emit NUL chars. Postgres text
    # columns reject 0x00, so a NUL in parsed_text fails the whole
    # match_candidate UPDATE and dead-letters the task on every retry.
    page = MagicMock()
    page.extract_text.return_value = "Budgeting\x00 Performance\x00Analysis \x00"
    reader = MagicMock()
    reader.pages = [page]
    with patch("rs_shared.core.services.cv_extraction.PdfReader", return_value=reader):
        assert extract_text(b"%PDF-fake", "pdf") == "Budgeting Performance Analysis"


def test_extract_text_legacy_doc_is_skipped():
    # Legacy binary .doc is unsupported — return "" rather than crashing.
    assert extract_text(b"\xd0\xcf\x11\xe0 legacy doc", "doc") == ""


def test_extract_text_unknown_extension_returns_empty():
    assert extract_text(b"whatever", "txt") == ""


def test_extract_text_corrupt_docx_returns_empty():
    # Not a real zip/docx — extraction raises and is swallowed.
    assert extract_text(b"not a real docx", "docx") == ""


def test_extract_text_refuses_a_zip_bomb_without_inflating_it():
    """Files stored before the upload check reach here too. The guard runs
    before python-docx, which would inflate every member in memory, and the
    refusal is soft: no text, so no summary, and the task acks."""
    with patch("rs_shared.core.services.cv_extraction.Document") as document:
        assert extract_text(make_docx_bomb(), "docx") == ""
    document.assert_not_called()
