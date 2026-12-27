"""CV text extraction for the worker: in a child process, never in-process.

A CV is untrusted input handed to PDF and DOCX parsers. A small file can still
make a parser use hundreds of MB or run for minutes, and the worker is a
512 MB task whose event loop runs every other task. So the parse happens in a
short-lived child (``rs_shared.extraction.child``) with an address-space limit
and a wall-clock timeout. Whatever goes wrong there (killed, timed out,
``MemoryError``, a crash, garbage output) ends as ``""``: the caller treats it
as "no text", skips the summary and acks the SQS message. Raising instead
would only redeliver the same file to the same failure.

The child is started with ``asyncio.create_subprocess_exec`` (exec, not fork:
the worker has threads and an SQS client), with a minimal environment, so it
holds none of the worker's secrets.
"""

from __future__ import annotations

import asyncio
import logging
import re
import signal
import sys

logger = logging.getLogger(__name__)

# Sizing, measured 2026-12-27 (CPython 3.12). The worker task is 512 MB,
# shared by the app and the Alloy sidecar, which together peaked at ~265 MB
# over 14 days (infra: ecs-worker). The parent worker alone is ~113 MB RSS.
# That leaves ~247 MB, so the child gets 192 MB, a 55 MB margin.
# RLIMIT_AS counts virtual memory, so the number comes from the peak *virtual*
# size (VmPeak, MALLOC_ARENA_MAX=1) of normal extractions, not their RSS:
#   16-page PDF made by LibreOffice (128 KB):  VmPeak  70 MB, RSS 45 MB
#   same CV as DOCX (38 KB):                   VmPeak  74 MB, RSS 49 MB
#   largest DOCX the upload guard admits
#     (800 KB, ~5 MB of XML):                  VmPeak 149 MB, RSS 122 MB
# A bare interpreter with the parsers imported is ~42 MB RSS; importing
# ``rs_shared.core`` as well would add ~90 MB, which is why the child's code
# lives in ``rs_shared.extraction`` and imports nothing from ``core``.
_MEMORY_LIMIT_BYTES = 192 * 1024 * 1024
# 45 s: the near-maximal DOCX above takes 4.5 s of CPU on a laptop core, so
# ~20 s on a 0.25 vCPU task; a normal CV takes under 1 s. Well inside the 300 s
# SQS visibility timeout.
_TIMEOUT_SECONDS = 45.0
# Same set as ``extraction.text``, kept here so the worker never imports pypdf.
_EXTRACTABLE = {"pdf", "docx"}
# ``-I``: no PYTHON* variables, no user site, no cwd on sys.path. Tests swap
# this for a stub that misbehaves on purpose.
_CHILD_COMMAND = (sys.executable, "-I", "-m", "rs_shared.extraction.child")
_MAX_STDERR_LINES = 20
_TOKEN_RE = re.compile(r"^[a-z][a-z0-9_]{0,63}$")
_MAX_TEXT_BYTES = 1024 * 1024  # the child's text is capped at 50,000 chars
_CHILD_ENV = {"MALLOC_ARENA_MAX": "1", "LANG": "C.UTF-8"}


def _reasons(stderr: bytes) -> list[str]:
    """Log tokens the child reported. Only bare snake_case words are kept:
    anything else on stderr might be file content."""
    lines = stderr.decode("utf-8", "replace").splitlines()
    return [line for line in lines if _TOKEN_RE.match(line)][:_MAX_STDERR_LINES]


async def _stop(proc: asyncio.subprocess.Process) -> None:
    """Kill the child if it still runs and reap it."""
    if proc.returncode is None:
        try:
            proc.kill()
        except ProcessLookupError:
            pass
    await proc.wait()


async def extract_text(
    content: bytes,
    ext: str,
    *,
    memory_limit: int | None = None,
    timeout: float | None = None,
) -> str:
    """Extract plain text from a resume file's bytes, in a limited child.

    ``ext`` is the bare extension, case-insensitive. Returns ``""`` for an
    unsupported type, a file with no text, and every failure of the child.
    Never raises for a bad file; cancelling the caller kills the child.
    """
    ext = ext.lower().lstrip(".")
    if ext not in _EXTRACTABLE:  # e.g. legacy .doc: no need for a process
        logger.info("cv_extract_unsupported_ext", extra={"ext": ext})
        return ""
    limit = _MEMORY_LIMIT_BYTES if memory_limit is None else memory_limit
    wait = _TIMEOUT_SECONDS if timeout is None else timeout
    try:
        proc = await asyncio.create_subprocess_exec(
            *_CHILD_COMMAND,
            ext,
            str(limit),
            stdin=asyncio.subprocess.PIPE,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
            env=_CHILD_ENV,
        )
    except OSError:
        logger.warning("cv_extract_child_not_started", exc_info=True)
        return ""
    try:
        out, err = await asyncio.wait_for(proc.communicate(content), wait)
    except TimeoutError:
        logger.warning("cv_extract_timeout", extra={"ext": ext, "seconds": wait})
        return ""
    finally:
        # Also on cancellation of the caller: no child outlives the call.
        await _stop(proc)
    reasons = _reasons(err)
    if proc.returncode != 0:
        code = proc.returncode
        logger.warning(
            "cv_extract_child_failed",
            extra={
                "ext": ext,
                "returncode": code,
                "signal": signal.Signals(-code).name if code < 0 else None,
                "reasons": reasons,
            },
        )
        return ""
    if reasons:
        logger.warning(
            "cv_extract_child_reported", extra={"ext": ext, "reasons": reasons}
        )
    try:
        return out[:_MAX_TEXT_BYTES].decode("utf-8")
    except UnicodeDecodeError:
        logger.warning("cv_extract_child_bad_output", extra={"ext": ext})
        return ""
