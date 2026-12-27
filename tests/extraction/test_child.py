"""Tests for rs_shared.extraction.child, the entry point run as a program."""

import subprocess
import sys

import pytest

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


@pytest.mark.parametrize(("ext", "module"), [("pdf", "pypdf"), ("docx", "docx")])
def test_a_parser_that_cannot_load_fails_the_child_not_the_file(ext, module):
    # A broken image, not a bad file: never "this file has no text".
    script = (
        "import sys\n"
        f"sys.modules[{module!r}] = None\n"
        "from rs_shared.extraction import child\n"
        f"sys.exit(child.main(['child', {ext!r}, '{_LIMIT}']))\n"
    )
    done = subprocess.run(
        [sys.executable, "-I", "-c", script],
        input=b"%PDF",
        capture_output=True,
        timeout=60,
    )
    assert done.returncode not in (0, EXIT_MEMORY_LIMIT)
    assert done.stdout == b""
    assert (
        b"cv_extract_parser_unavailable\nexc_type=ModuleNotFoundError\n" in done.stderr
    )


def test_a_limit_too_low_for_the_imports_fails_the_child():
    done = _run("pdf", b"", limit=str(20 * 1024 * 1024))
    assert done.returncode not in (0, EXIT_MEMORY_LIMIT)
    assert done.stdout == b""


def _run_with_extract(body: str):
    """Runs the real child with ``extract_text`` replaced by ``body``."""
    script = (
        "import sys\n"
        "import rs_shared.extraction.text as text\n"
        f"text.extract_text = lambda content, ext: {body}\n"
        "from rs_shared.extraction import child\n"
        f"sys.exit(child.main(['child', 'pdf', '{_LIMIT}']))\n"
    )
    return subprocess.run(
        [sys.executable, "-I", "-c", script],
        input=b"%PDF",
        capture_output=True,
        timeout=60,
    )


def test_going_over_the_memory_limit_while_extracting_exits_with_the_memory_code():
    done = _run_with_extract("(_ for _ in ()).throw(MemoryError())")
    assert (done.returncode, done.stdout) == (EXIT_MEMORY_LIMIT, b"")
    assert b"cv_extract_memory_limit\n" in done.stderr


def test_an_unsupported_extension_gives_no_text():
    done = _run("txt", b"hello")
    assert (done.returncode, done.stdout) == (0, b"")


def test_text_that_is_not_valid_unicode_is_written_with_replacements():
    # A parser can return a lone surrogate from a malformed text map; a strict
    # encode would make the child exit 1, which the worker retries as a fault.
    done = _run_with_extract("'a\\ud800b'")
    assert (done.returncode, done.stdout) == (0, b"a?b")
