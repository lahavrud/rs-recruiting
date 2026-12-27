"""Tests for rs_shared.extraction.text (synchronous, in-process)."""

import logging
from unittest.mock import MagicMock, patch

from rs_shared.extraction import text as text_module
from rs_shared.extraction.text import extract_text
from tests.conftest import make_docx_bomb
from tests.extraction.builders import make_docx


def test_extract_text_docx_real_roundtrip():
    content = make_docx("Python developer\nשלום עולם")
    out = extract_text(content, "docx")
    assert "Python developer" in out
    assert "שלום עולם" in out  # Hebrew preserved verbatim


def test_extract_text_ext_is_case_insensitive_and_dot_tolerant():
    content = make_docx("hello world")
    assert extract_text(content, "DOCX") == "hello world"
    assert extract_text(content, ".docx") == "hello world"


def test_extract_text_collapses_whitespace():
    page = MagicMock()
    page.extract_text.return_value = "Resume   text\n\n  here"
    reader = MagicMock()
    reader.pages = [page]
    with patch("rs_shared.extraction.pdf.PdfReader", return_value=reader):
        assert extract_text(b"%PDF-fake", "pdf") == "Resume text here"


def test_extract_text_strips_nul_bytes():
    # Some PDFs' font encodings make pypdf emit NUL chars. Postgres text
    # columns reject 0x00, so a NUL in parsed_text fails the whole
    # match_candidate UPDATE and dead-letters the task on every retry.
    page = MagicMock()
    page.extract_text.return_value = "Budgeting\x00 Performance\x00Analysis \x00"
    reader = MagicMock()
    reader.pages = [page]
    with patch("rs_shared.extraction.pdf.PdfReader", return_value=reader):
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
    bomb = make_docx_bomb()  # built with python-docx: before it is patched out
    with patch("docx.Document") as document:
        assert extract_text(bomb, "docx") == ""
    document.assert_not_called()


def test_a_memory_error_inside_extraction_is_reported_not_raised(monkeypatch, caplog):
    def boom(_content):
        raise MemoryError

    monkeypatch.setattr(text_module, "_extract_pdf", boom)
    with caplog.at_level(logging.WARNING):
        assert extract_text(b"%PDF", "pdf") == ""
    assert "cv_extract_memory_limit" in caplog.text
