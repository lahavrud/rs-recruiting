"""Tests for cv_extraction: the limited child process and its retry rule."""

import asyncio
import errno
import logging
import os
import sys
import time
from unittest.mock import AsyncMock

import pytest

from rs_shared.core.services import cv_extraction
from rs_shared.core.services.cv_extraction import CvExtractionError
from tests.conftest import make_docx_bomb
from tests.extraction.builders import make_docx, ops, pdf, stream


def _rss_mb() -> int:
    with open("/proc/self/status") as f:
        line = next(ln for ln in f if ln.startswith("VmRSS"))
    return int(line.split()[1]) // 1024


# ``cv_extraction.extract_text`` runs the parsing in a limited child. The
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
    doc = pdf([stream(ops("Dana Cohen"))])
    assert await cv_extraction.extract_text(doc, "pdf") == "Dana Cohen"


async def test_a_real_docx_is_extracted_by_the_child():
    text = await cv_extraction.extract_text(make_docx("שלום\nhello"), ".DOCX")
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
        _LIMIT_PRELUDE
        + "\ntry:\n b=bytearray(2_000_000_000)\nexcept MemoryError:\n sys.exit(3)",
    )
    before = _rss_mb()
    with caplog.at_level(logging.WARNING):
        out = await cv_extraction.extract_text(
            b"CV-CONTENT", "pdf", memory_limit=300 * 1024 * 1024
        )
    assert out == ""
    assert _rss_mb() - before < 50
    assert "cv_extract_child_failed" in caplog.text


async def test_the_real_child_raises_when_it_cannot_load_its_parser(
    monkeypatch, caplog
):
    """A parser that can't be imported is not the file's fault: it raises (SQS
    retries, the DLQ alerts) instead of reading as no text."""
    _stub_child(
        monkeypatch,
        "import sys\n"
        "sys.modules['pypdf'] = None\n"
        "from rs_shared.extraction import child\n"
        "sys.exit(child.main(sys.argv))\n",
    )
    with caplog.at_level(logging.WARNING):
        with pytest.raises(CvExtractionError):
            await cv_extraction.extract_text(pdf([stream(ops("Dana"))]), "pdf")
    (record,) = [r for r in caplog.records if r.msg == "cv_extract_child_failed"]
    assert record.reasons == [
        "cv_extract_parser_unavailable",
        "exc_type=ModuleNotFoundError",
    ]


async def test_the_real_child_raises_when_the_limit_is_too_low_for_its_imports(
    caplog,
):
    with caplog.at_level(logging.WARNING):
        with pytest.raises(CvExtractionError):
            await cv_extraction.extract_text(
                pdf([stream(ops("Dana"))]), "pdf", memory_limit=20 * 1024 * 1024
            )
    assert "cv_extract_child_failed" in caplog.text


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
        out = await cv_extraction.extract_text(b"CV-CONTENT", "pdf", timeout=3)
    assert out == ""
    assert time.monotonic() - started < 15
    assert "cv_extract_timeout" in caplog.text
    # On a slow runner the stub may not have started before the timeout; if it
    # never wrote its pid there is nothing left to check.
    if pidfile.exists() and pidfile.read_text():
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
        "import os,signal;os.kill(os.getpid(),signal.SIGSEGV)",  # a crash
        "import os,signal;os.kill(os.getpid(),signal.SIGRTMIN+6)",  # no enum name
        "import sys;sys.stdout.buffer.write(b'\\xff\\xfe');",  # not text
    ],
)
async def test_a_child_failing_on_the_file_returns_empty_and_logs_no_content(
    monkeypatch, caplog, code
):
    _stub_child(monkeypatch, code)
    with caplog.at_level(logging.WARNING):
        assert await cv_extraction.extract_text(b"CV-CONTENT", "pdf") == ""
    assert "cv_extract_child" in caplog.text
    assert "CV-CONTENT" not in caplog.text
    assert not any("CV-CONTENT" in str(r.__dict__) for r in caplog.records)


@pytest.mark.parametrize(
    "code",
    [
        "import os;os._exit(9)",  # exits with a code the child never uses
        "import os,signal;os.kill(os.getpid(),signal.SIGKILL)",  # not our kill
        "raise RuntimeError('CV-CONTENT')",  # could not run at all
    ],
)
async def test_a_child_that_is_itself_broken_raises_so_the_task_is_retried(
    monkeypatch, caplog, code
):
    _stub_child(monkeypatch, code)
    with caplog.at_level(logging.WARNING), pytest.raises(CvExtractionError):
        await cv_extraction.extract_text(b"CV-CONTENT", "pdf")
    assert "CV-CONTENT" not in caplog.text


async def test_the_child_not_starting_raises_so_the_task_is_retried(monkeypatch):
    spawn = AsyncMock(side_effect=OSError(errno.EAGAIN, "try again"))
    monkeypatch.setattr(asyncio, "create_subprocess_exec", spawn)
    with pytest.raises(CvExtractionError):
        await cv_extraction.extract_text(b"x", "pdf")


async def test_an_image_where_the_child_cannot_be_imported_raises(monkeypatch):
    _stub_child(monkeypatch, "import module_that_is_not_installed")
    with pytest.raises(CvExtractionError):
        await cv_extraction.extract_text(b"x", "pdf")


def test_the_relayed_tokens_are_deduplicated_and_bounded():
    err = b"a_token\na_token\nreason=ratio\nsecret CV line\nexc_type=KeyError\n"
    assert cv_extraction._reasons(err) == [
        "a_token",
        "reason=ratio",
        "exc_type=KeyError",
    ]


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
