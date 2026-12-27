"""Tests for rs_shared.extraction.child, the entry point run as a program."""

import subprocess
import sys

from rs_shared.extraction.child import EXIT_MEMORY_LIMIT
from tests.conftest import make_docx_bomb
from tests.extraction.builders import make_docx, ops, pdf, stream

_LIMIT = str(192 * 1024 * 1024)


def _run(ext: str, content: bytes, limit: str = _LIMIT):
    return subprocess.run(
        [sys.executable, "-I", "-m", "rs_shared.extraction.child", ext, limit],
        input=content,
        capture_output=True,
        timeout=60,
    )


def test_it_reads_the_file_from_stdin_and_writes_only_the_text_to_stdout():
    done = _run("pdf", pdf([stream(ops("Dana Cohen"))]))
    assert done.returncode == 0
    assert done.stdout == b"Dana Cohen"


def test_it_extracts_a_docx():
    done = _run("docx", make_docx("שלום\nhello"))
    assert (done.returncode, done.stdout) == (0, "שלום hello".encode())


def test_a_file_it_refuses_exits_zero_with_no_text_and_names_the_reason():
    done = _run("docx", make_docx_bomb())
    assert done.returncode == 0
    assert done.stdout == b""
    assert b"cv_extract_unsafe_docx\n" in done.stderr
    assert b"reason=" in done.stderr


def test_a_file_that_cannot_be_parsed_names_only_the_exception_class():
    done = _run("pdf", b"CV-CONTENT not a pdf")
    assert (done.returncode, done.stdout) == (0, b"")
    assert b"exc_type=" in done.stderr
    assert b"CV-CONTENT" not in done.stderr
    assert b"Traceback" not in done.stderr


def test_going_over_the_memory_limit_exits_with_the_memory_code():
    done = _run("pdf", b"", limit=str(20 * 1024 * 1024))
    assert done.returncode == EXIT_MEMORY_LIMIT
    assert done.stdout == b""


def test_an_unsupported_extension_gives_no_text():
    done = _run("txt", b"hello")
    assert (done.returncode, done.stdout) == (0, b"")
