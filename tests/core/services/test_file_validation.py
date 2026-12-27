"""Tests for magic byte file validation."""

import pytest

from rs_shared.core.services.file_validation import (
    MAX_DISPLAY_FILENAME_LEN,
    clean_display_filename,
    has_invisible_chars,
    is_valid_document_magic_bytes,
    is_valid_image_magic_bytes,
)
from tests.conftest import make_docx, make_docx_bomb

# ── Real magic byte headers ───────────────────────────────────────────────────

_JPEG_HEADER = b"\xff\xd8\xff\xe0" + b"\x00" * 100
_PNG_HEADER = b"\x89PNG\r\n\x1a\n" + b"\x00" * 100
_GIF87_HEADER = b"GIF87a" + b"\x00" * 100
_GIF89_HEADER = b"GIF89a" + b"\x00" * 100
_WEBP_HEADER = b"RIFF\x00\x00\x00\x00WEBP" + b"\x00" * 100
_PDF_HEADER = b"%PDF-1.4" + b"\x00" * 100
_DOC_HEADER = b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1" + b"\x00" * 100
_DOCX_HEADER = make_docx()

_EXE_HEADER = b"MZ" + b"\x00" * 100  # Windows PE


# ── Image validation ──────────────────────────────────────────────────────────


def test_jpeg_valid():
    assert is_valid_image_magic_bytes(_JPEG_HEADER, "image/jpeg") is True


def test_png_valid():
    assert is_valid_image_magic_bytes(_PNG_HEADER, "image/png") is True


def test_gif87_valid():
    assert is_valid_image_magic_bytes(_GIF87_HEADER, "image/gif") is True


def test_gif89_valid():
    assert is_valid_image_magic_bytes(_GIF89_HEADER, "image/gif") is True


def test_webp_valid():
    assert is_valid_image_magic_bytes(_WEBP_HEADER, "image/webp") is True


def test_exe_disguised_as_jpeg():
    assert is_valid_image_magic_bytes(_EXE_HEADER, "image/jpeg") is False


def test_exe_disguised_as_png():
    assert is_valid_image_magic_bytes(_EXE_HEADER, "image/png") is False


def test_jpeg_declared_as_png():
    assert is_valid_image_magic_bytes(_JPEG_HEADER, "image/png") is False


def test_png_declared_as_jpeg():
    assert is_valid_image_magic_bytes(_PNG_HEADER, "image/jpeg") is False


def test_pdf_declared_as_image():
    assert is_valid_image_magic_bytes(_PDF_HEADER, "image/jpeg") is False


def test_empty_data_image():
    assert is_valid_image_magic_bytes(b"", "image/jpeg") is False


def test_unknown_mime_type():
    assert is_valid_image_magic_bytes(_JPEG_HEADER, "image/tiff") is False


# ── Document validation ───────────────────────────────────────────────────────


def test_pdf_valid():
    assert is_valid_document_magic_bytes(_PDF_HEADER, "pdf") is True


def test_doc_valid():
    assert is_valid_document_magic_bytes(_DOC_HEADER, "doc") is True


def test_docx_valid():
    assert is_valid_document_magic_bytes(_DOCX_HEADER, "docx") is True


def test_exe_disguised_as_pdf():
    assert is_valid_document_magic_bytes(_EXE_HEADER, "pdf") is False


def test_exe_disguised_as_doc():
    assert is_valid_document_magic_bytes(_EXE_HEADER, "doc") is False


def test_exe_disguised_as_docx():
    assert is_valid_document_magic_bytes(_EXE_HEADER, "docx") is False


def test_pdf_declared_as_doc():
    assert is_valid_document_magic_bytes(_PDF_HEADER, "doc") is False


def test_docx_declared_as_pdf():
    assert is_valid_document_magic_bytes(_DOCX_HEADER, "pdf") is False


def test_empty_data_document():
    assert is_valid_document_magic_bytes(b"", "pdf") is False


def test_unknown_extension():
    assert is_valid_document_magic_bytes(_PDF_HEADER, "txt") is False


# ── WebP edge cases ───────────────────────────────────────────────────────────


def test_webp_wrong_riff():
    bad = b"XXXX\x00\x00\x00\x00WEBP" + b"\x00" * 100
    assert is_valid_image_magic_bytes(bad, "image/webp") is False


def test_webp_wrong_type():
    bad = b"RIFF\x00\x00\x00\x00JPEG" + b"\x00" * 100
    assert is_valid_image_magic_bytes(bad, "image/webp") is False


def test_webp_too_short():
    assert is_valid_image_magic_bytes(b"RIFF", "image/webp") is False


def test_a_zip_header_alone_is_not_a_docx():
    """A ZIP header says nothing about the contents (any archive passed)."""
    assert is_valid_document_magic_bytes(b"PK\x03\x04" + b"\x00" * 100, "docx") is False


def test_a_docx_zip_bomb_is_rejected():
    assert is_valid_document_magic_bytes(make_docx_bomb(), "docx") is False


# ── Display filenames ─────────────────────────────────────────────────────────

_RLO = "\u202e"


@pytest.mark.parametrize(
    ("raw", "clean"),
    [
        (f"cv{_RLO}fdp.exe", "cvfdp.exe"),  # reads as "cvexe.pdf" when shown
        ("\u2067קורות חיים\u2069.pdf", "קורות חיים.pdf"),  # isolates
        ("cv\x00\r\nname.pdf", "cvname.pdf"),
        ("cv\u200b.pdf", "cv.pdf"),  # zero-width space
        ("C:\\Users\\dana\\cv.pdf", "cv.pdf"),
        ("../../etc/cv.pdf", "cv.pdf"),
        ("  my   cv (1).pdf ", "my cv (1).pdf"),
        ("", "resume"),
        (".pdf", "resume.pdf"),
        (f"{_RLO}", "resume"),
        ('CV: "Dana" <final>?.pdf', "CV Dana final.pdf"),
        ("cv...v2..pdf", "cv.v2.pdf"),
    ],
)
def test_clean_display_filename(raw, clean):
    assert clean_display_filename(raw) == clean


def test_clean_display_filename_caps_the_length_and_keeps_the_extension():
    cleaned = clean_display_filename("א" * 250 + ".docx")
    assert len(cleaned) == MAX_DISPLAY_FILENAME_LEN
    assert cleaned.endswith(".docx")


@pytest.mark.parametrize(
    "raw", ["CV: Dana.pdf", f"a{_RLO}b.pdf", "x" * 99 + "..pdf", "a..b.pdf", "../c.pdf"]
)
def test_a_cleaned_label_is_accepted_back_by_a_rename(raw):
    """The label shown is what a rename PATCH submits back: never a 422."""
    from rs_shared.schemas import CandidateMeUpdate

    cleaned = clean_display_filename(raw)
    assert CandidateMeUpdate(resume_filename=cleaned).resume_filename == cleaned


def test_has_invisible_chars():
    assert has_invisible_chars(f"cv{_RLO}fdp.exe")
    assert has_invisible_chars("cv\n.pdf")
    assert not has_invisible_chars("קורות חיים (1).pdf")
