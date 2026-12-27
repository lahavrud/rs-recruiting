"""Tests for rs_shared.extraction.pdf: the caps that keep a PDF cheap."""

import pytest
from pypdf import PageObject

from rs_shared.extraction.text import extract_text
from tests.extraction.builders import ops, pdf, stream

# Hand-built PDFs (builders.py): what a bomb looks like is decided by the page
# tree and the streams, which no PDF library writes on request.


def _count_page_reads(monkeypatch) -> list[int]:
    calls: list[int] = []
    real = PageObject.extract_text

    def counting(self, *args, **kwargs):
        calls.append(1)
        return real(self, *args, **kwargs)

    monkeypatch.setattr(PageObject, "extract_text", counting)
    return calls


def test_a_real_pdf_page_is_read():
    assert extract_text(pdf([stream(ops("Dana Cohen"))]), "pdf") == "Dana Cohen"


def test_only_the_first_20_pages_are_read(monkeypatch):
    """20,000 pages sharing one stream were a 3 MB file that took extract_text
    to 943 MB and 47 s. A CV's text is in its first pages."""
    calls = _count_page_reads(monkeypatch)
    text = extract_text(pdf([stream(ops("Dana"))], repeat=500), "pdf")
    assert len(calls) == 20
    assert text.split() == ["Dana"] * 20


def test_reading_stops_at_the_text_cap(monkeypatch):
    calls = _count_page_reads(monkeypatch)
    page = stream(ops("x" * 100, lines=300))  # ~30,000 characters
    text = extract_text(pdf([page], repeat=5), "pdf")
    assert len(calls) == 2
    assert len(text) == 50_000


def test_a_page_whose_stream_inflates_past_the_cap_is_skipped(monkeypatch):
    """One page inflating to 50 MB ran past 5 minutes. It is measured without
    being decoded whole, skipped, and the next page is still read."""
    calls = _count_page_reads(monkeypatch)
    bomb = stream(ops("A" * 100, lines=25_000))  # ~2.6 MB of operators
    text = extract_text(pdf([bomb, stream(ops("Dana Cohen"))]), "pdf")
    assert text == "Dana Cohen"
    assert len(calls) == 1


def test_the_pages_share_one_content_budget(monkeypatch):
    calls = _count_page_reads(monkeypatch)
    # ~1.5 MB each, under 2 MB alone, mostly a comment (so little text).
    page = stream(ops("Dana") + b"\n%" + b"x" * 1_500_000)
    text = extract_text(pdf([page, page, page]), "pdf")
    assert len(calls) == 2  # the third would pass 4 MB
    assert text.split() == ["Dana", "Dana"]


def test_a_form_the_page_draws_counts_toward_the_page(monkeypatch):
    calls = _count_page_reads(monkeypatch)
    form = stream(ops("A" * 100, lines=25_000)).replace(
        b"<< ", b"<< /Type /XObject /Subtype /Form /BBox [0 0 612 792] ", 1
    )
    extract_text(pdf([stream(b"/Fm1 Do")], extra=[form]), "pdf")
    assert calls == []


@pytest.mark.parametrize(
    "filters",
    [("/ASCII85Decode", "/FlateDecode"), ("/ASCIIHexDecode",), ()],
)
def test_text_encoded_content_streams_are_still_read(filters):
    """Some older producers put an ASCII stage before Flate: measured too."""
    doc = pdf([stream(ops("Dana Cohen"), filters)])
    assert extract_text(doc, "pdf") == "Dana Cohen"


def test_a_filter_that_cant_be_measured_is_skipped(monkeypatch):
    """pypdf would decode it whole (up to 75 MB) and keep the result."""
    calls = _count_page_reads(monkeypatch)
    doc = pdf([stream(ops("Dana"), ("/RunLengthDecode",))])
    assert extract_text(doc, "pdf") == ""
    assert calls == []


def test_a_page_tree_past_1000_entries_is_not_read():
    """pypdf builds every page object on the first read: 66,000 shared-stream
    pages in 10 MB took 367 MB before one page was read. Not a CV."""
    assert extract_text(pdf([stream(ops("Dana"))], repeat=1_001), "pdf") == ""
