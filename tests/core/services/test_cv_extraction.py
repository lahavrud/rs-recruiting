"""Tests for CV text extraction (in-process parsing and the isolating child)."""

import asyncio
import base64
import io
import logging
import os
import sys
import time
import zlib
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from docx import Document
from pypdf import PageObject

from rs_shared.core.services import cv_extraction
from rs_shared.extraction import text as text_module
from rs_shared.extraction.text import extract_text
from tests.conftest import make_docx_bomb


def _rss_mb() -> int:
    with open("/proc/self/status") as f:
        line = next(ln for ln in f if ln.startswith("VmRSS"))
    return int(line.split()[1]) // 1024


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
    with patch("rs_shared.extraction.text.PdfReader", return_value=reader):
        assert extract_text(b"%PDF-fake", "pdf") == "Resume text here"


def test_extract_text_strips_nul_bytes():
    # Some PDFs' font encodings make pypdf emit NUL chars. Postgres text
    # columns reject 0x00, so a NUL in parsed_text fails the whole
    # match_candidate UPDATE and dead-letters the task on every retry.
    page = MagicMock()
    page.extract_text.return_value = "Budgeting\x00 Performance\x00Analysis \x00"
    reader = MagicMock()
    reader.pages = [page]
    with patch("rs_shared.extraction.text.PdfReader", return_value=reader):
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
    with patch("rs_shared.extraction.text.Document") as document:
        assert extract_text(make_docx_bomb(), "docx") == ""
    document.assert_not_called()


# --- PDF caps --------------------------------------------------------------
# Hand-built PDFs: what a bomb looks like is decided by the page tree and the
# streams, which no PDF library writes on request.


def _ops(text: str, lines: int = 1) -> bytes:
    """Content-stream operators that draw ``text`` on ``lines`` lines."""
    body = b"\n".join(b"(" + text.encode() + b") '" for _ in range(lines))
    return b"BT /F1 9 Tf 20 780 Td 11 TL\n" + body + b"\nET"


def _stream(data: bytes, filters: tuple[str, ...] = ("/FlateDecode",)) -> bytes:
    for name in reversed(filters):
        data = {
            "/FlateDecode": zlib.compress,
            "/ASCII85Decode": lambda d: base64.a85encode(d) + b"~>",
            "/ASCIIHexDecode": lambda d: d.hex().encode() + b">",
            "/RunLengthDecode": lambda d: d,  # never decoded: skipped first
        }[name](data)
    names = " ".join(filters).encode()
    head = b"<< /Length %d /Filter [%s] >>\nstream\n" % (len(data), names)
    return head + data + b"\nendstream"


def _pdf(pages: list[bytes], *, repeat: int = 1, extra: list[bytes] = ()) -> bytes:
    """A PDF of one page per content stream in ``pages``, the whole list
    repeated ``repeat`` times with the streams shared. ``extra`` objects come
    after the pages' (a form a page draws as ``/Fm1``)."""
    first_extra = 4 + len(pages) + len(pages) * repeat
    kids, page_objs = [], []
    for r in range(repeat):
        for i in range(len(pages)):
            kids.append(b"%d 0 R" % (4 + len(pages) + r * len(pages) + i))
            xobj = b" /XObject << /Fm1 %d 0 R >>" % first_extra if extra else b""
            page_objs.append(
                b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] "
                b"/Resources << /Font << /F1 3 0 R >>%s >> /Contents %d 0 R >>"
                % (xobj, 4 + i)
            )
    objs = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [%s] /Count %d >>" % (b" ".join(kids), len(kids)),
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
        *pages,
        *page_objs,
        *extra,
    ]
    out = bytearray(b"%PDF-1.4\n")
    offsets = []
    for n, body in enumerate(objs, 1):
        offsets.append(len(out))
        out += b"%d 0 obj\n" % n + body + b"\nendobj\n"
    xref = len(out)
    out += b"xref\n0 %d\n0000000000 65535 f \n" % (len(objs) + 1)
    out += b"".join(b"%010d 00000 n \n" % o for o in offsets)
    out += b"trailer\n<< /Size %d /Root 1 0 R >>\n" % (len(objs) + 1)
    return bytes(out + b"startxref\n%d\n%%%%EOF\n" % xref)


def _count_page_reads(monkeypatch) -> list[int]:
    calls: list[int] = []
    real = PageObject.extract_text

    def counting(self, *args, **kwargs):
        calls.append(1)
        return real(self, *args, **kwargs)

    monkeypatch.setattr(PageObject, "extract_text", counting)
    return calls


def test_a_real_pdf_page_is_read():
    assert extract_text(_pdf([_stream(_ops("Dana Cohen"))]), "pdf") == "Dana Cohen"


def test_only_the_first_20_pages_are_read(monkeypatch):
    """20,000 pages sharing one stream were a 3 MB file that took extract_text
    to 943 MB and 47 s. A CV's text is in its first pages."""
    calls = _count_page_reads(monkeypatch)
    text = extract_text(_pdf([_stream(_ops("Dana"))], repeat=500), "pdf")
    assert len(calls) == 20
    assert text.split() == ["Dana"] * 20


def test_reading_stops_at_the_text_cap(monkeypatch):
    calls = _count_page_reads(monkeypatch)
    page = _stream(_ops("x" * 100, lines=300))  # ~30,000 characters
    text = extract_text(_pdf([page], repeat=5), "pdf")
    assert len(calls) == 2
    assert len(text) == 50_000


def test_a_page_whose_stream_inflates_past_the_cap_is_skipped(monkeypatch):
    """One page inflating to 50 MB ran past 5 minutes. It is measured without
    being decoded whole, skipped, and the next page is still read."""
    calls = _count_page_reads(monkeypatch)
    bomb = _stream(_ops("A" * 100, lines=25_000))  # ~2.6 MB of operators
    text = extract_text(_pdf([bomb, _stream(_ops("Dana Cohen"))]), "pdf")
    assert text == "Dana Cohen"
    assert len(calls) == 1


def test_the_pages_share_one_content_budget(monkeypatch):
    calls = _count_page_reads(monkeypatch)
    # ~1.5 MB each, under 2 MB alone, mostly a comment (so little text).
    page = _stream(_ops("Dana") + b"\n%" + b"x" * 1_500_000)
    text = extract_text(_pdf([page, page, page]), "pdf")
    assert len(calls) == 2  # the third would pass 4 MB
    assert text.split() == ["Dana", "Dana"]


def test_a_form_the_page_draws_counts_toward_the_page(monkeypatch):
    calls = _count_page_reads(monkeypatch)
    form = _stream(_ops("A" * 100, lines=25_000)).replace(
        b"<< ", b"<< /Type /XObject /Subtype /Form /BBox [0 0 612 792] ", 1
    )
    extract_text(_pdf([_stream(b"/Fm1 Do")], extra=[form]), "pdf")
    assert calls == []


@pytest.mark.parametrize(
    "filters",
    [("/ASCII85Decode", "/FlateDecode"), ("/ASCIIHexDecode",), ()],
)
def test_text_encoded_content_streams_are_still_read(filters):
    """Some older producers put an ASCII stage before Flate: measured too."""
    pdf = _pdf([_stream(_ops("Dana Cohen"), filters)])
    assert extract_text(pdf, "pdf") == "Dana Cohen"


def test_a_filter_that_cant_be_measured_is_skipped(monkeypatch):
    """pypdf would decode it whole (up to 75 MB) and keep the result."""
    calls = _count_page_reads(monkeypatch)
    pdf = _pdf([_stream(_ops("Dana"), ("/RunLengthDecode",))])
    assert extract_text(pdf, "pdf") == ""
    assert calls == []


def test_a_page_tree_past_1000_entries_is_not_read():
    """pypdf builds every page object on the first read: 66,000 shared-stream
    pages in 10 MB took 367 MB before one page was read. Not a CV."""
    assert extract_text(_pdf([_stream(_ops("Dana"))], repeat=1_001), "pdf") == ""


# --- the child process -----------------------------------------------------
# ``cv_extraction.extract_text`` runs the parsing above in a limited child. The
# failure tests swap the child for a stub that misbehaves on purpose, so none
# of them needs a hostile file or hundreds of MB.


def _stub_child(monkeypatch, code: str) -> None:
    """Run ``code`` in place of the real child. Like it, it gets the extension
    and the memory limit in bytes as sys.argv[1] and [2]."""
    monkeypatch.setattr(
        cv_extraction, "_CHILD_COMMAND", (sys.executable, "-I", "-c", code)
    )


_LIMIT_PRELUDE = (
    "import resource,sys;"
    "n=int(sys.argv[2]);resource.setrlimit(resource.RLIMIT_AS,(n,n));"
)


def _sleeper(pidfile) -> str:
    """Stub child code: record its pid, then sleep."""
    return (
        "import os,time;"
        f"open({str(pidfile)!r},'w').write(str(os.getpid()));time.sleep(60)"
    )


def _pid_alive(pid: int) -> bool:
    """True while the process exists, zombie or not (killed but not reaped)."""
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    return True


async def test_a_real_pdf_is_extracted_by_the_child():
    pdf = _pdf([_stream(_ops("Dana Cohen"))])
    assert await cv_extraction.extract_text(pdf, "pdf") == "Dana Cohen"


async def test_a_real_docx_is_extracted_by_the_child():
    text = await cv_extraction.extract_text(_make_docx("שלום\nhello"), ".DOCX")
    assert text == "שלום hello"


async def test_the_docx_guard_still_applies_in_the_child():
    assert await cv_extraction.extract_text(make_docx_bomb(), "docx") == ""


async def test_an_unsupported_extension_starts_no_process(monkeypatch):
    _stub_child(monkeypatch, "raise SystemExit(99)")
    spawn = AsyncMock()
    monkeypatch.setattr(asyncio, "create_subprocess_exec", spawn)
    assert await cv_extraction.extract_text(b"\xd0\xcf", "doc") == ""
    spawn.assert_not_called()


async def test_the_child_has_none_of_the_workers_environment(monkeypatch):
    monkeypatch.setenv("DATABASE_URL", "postgresql://secret")
    _stub_child(
        monkeypatch,
        "import os,sys;sys.stdout.write(str(sorted(os.environ)))",
    )
    out = await cv_extraction.extract_text(b"x", "pdf")
    assert "DATABASE_URL" not in out
    assert "MALLOC_ARENA_MAX" in out


async def test_a_child_over_its_memory_limit_returns_empty_and_the_parent_is_unchanged(
    monkeypatch, caplog
):
    """The stub asks for far more than its limit; the real kernel limit makes
    that a MemoryError in the child. The test process does not grow."""
    _stub_child(
        monkeypatch,
        _LIMIT_PRELUDE + "b=bytearray(2_000_000_000);sys.stdout.write('NOT REACHED')",
    )
    before = _rss_mb()
    with caplog.at_level(logging.WARNING):
        out = await cv_extraction.extract_text(
            b"CV-CONTENT", "pdf", memory_limit=300 * 1024 * 1024
        )
    assert out == ""
    assert _rss_mb() - before < 50
    assert "cv_extract_child_failed" in caplog.text


async def test_the_real_child_returns_empty_when_it_cannot_even_start(caplog):
    """A limit below what the interpreter needs: the real child dies, and the
    result is "" and a warning, not an exception."""
    with caplog.at_level(logging.WARNING):
        out = await cv_extraction.extract_text(
            _pdf([_stream(_ops("Dana"))]), "pdf", memory_limit=20 * 1024 * 1024
        )
    assert out == ""
    assert "cv_extract_child_failed" in caplog.text


def test_a_memory_error_inside_extraction_is_reported_not_raised(monkeypatch, caplog):
    def boom(_content):
        raise MemoryError

    monkeypatch.setattr(text_module, "_extract_pdf", boom)
    with caplog.at_level(logging.WARNING):
        assert extract_text(b"%PDF", "pdf") == ""
    assert "cv_extract_memory_limit" in caplog.text


async def test_a_child_past_the_timeout_is_killed_and_reaped(
    monkeypatch, tmp_path, caplog
):
    pidfile = tmp_path / "pid"
    _stub_child(
        monkeypatch,
        _sleeper(pidfile),
    )
    started = time.monotonic()
    with caplog.at_level(logging.WARNING):
        out = await cv_extraction.extract_text(b"CV-CONTENT", "pdf", timeout=0.7)
    assert out == ""
    assert time.monotonic() - started < 10
    assert "cv_extract_timeout" in caplog.text
    assert not _pid_alive(int(pidfile.read_text()))


async def test_cancelling_the_caller_kills_and_reaps_the_child(monkeypatch, tmp_path):
    pidfile = tmp_path / "pid"
    _stub_child(
        monkeypatch,
        _sleeper(pidfile),
    )
    task = asyncio.create_task(cv_extraction.extract_text(b"x", "pdf", timeout=60))
    for _ in range(100):
        if pidfile.exists() and pidfile.read_text():
            break
        await asyncio.sleep(0.05)
    pid = int(pidfile.read_text())
    assert _pid_alive(pid)

    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task
    assert not _pid_alive(pid)


@pytest.mark.parametrize(
    "code",
    [
        "import os;os._exit(3)",  # a crash
        "import os,signal;os.kill(os.getpid(),signal.SIGKILL)",  # OOM-killed
        "import sys;sys.stdout.buffer.write(b'\\xff\\xfe');",  # not text
        "raise RuntimeError('CV-CONTENT')",  # an uncaught error
    ],
)
async def test_a_crashing_child_returns_empty_and_logs_no_content(
    monkeypatch, caplog, code
):
    _stub_child(monkeypatch, code)
    with caplog.at_level(logging.WARNING):
        assert await cv_extraction.extract_text(b"CV-CONTENT", "pdf") == ""
    assert "cv_extract_child" in caplog.text
    assert "CV-CONTENT" not in caplog.text
    assert not any("CV-CONTENT" in str(r.__dict__) for r in caplog.records)


async def test_only_bare_tokens_on_the_childs_stderr_are_relayed(monkeypatch, caplog):
    _stub_child(
        monkeypatch,
        "import sys;sys.stderr.write('some_token\\nsecret CV line\\n');"
        "sys.stdout.write('ok')",
    )
    with caplog.at_level(logging.WARNING):
        assert await cv_extraction.extract_text(b"x", "pdf") == "ok"
    reported = [
        r for r in caplog.records if r.getMessage() == "cv_extract_child_reported"
    ]
    assert reported[0].reasons == ["some_token"]
    assert "secret" not in caplog.text


async def test_the_event_loop_is_not_blocked_while_the_child_runs(monkeypatch):
    _stub_child(monkeypatch, "import time;time.sleep(1);print('done')")
    ticks = 0

    async def ticker():
        nonlocal ticks
        while True:
            await asyncio.sleep(0.05)
            ticks += 1

    t = asyncio.create_task(ticker())
    assert await cv_extraction.extract_text(b"x", "pdf") == "done\n"
    t.cancel()
    assert ticks >= 10
