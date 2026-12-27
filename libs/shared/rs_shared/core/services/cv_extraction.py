"""CV text extraction for the worker: in a child process, never in-process.

A CV is untrusted input handed to PDF and DOCX parsers. A small file can still
make a parser use hundreds of MB or run for minutes, and the worker is a
512 MB task whose event loop runs every other task. So the parse happens in a
short-lived child (``rs_shared.extraction.child``) with an address-space limit
and a wall-clock timeout.

Retry rule: what is the file's fault returns ``""`` (the caller treats it as
"no text", skips the summary and acks the SQS message, since redelivering the
same file would only repeat the failure). What is not the file's fault raises
``CvExtractionError``, so the transaction rolls back, SQS redelivers, and a
persistent fault reaches the alerted DLQ.

- ``""``: the timeout we enforced; the memory limit; a parser error, refusal
  or empty result (the child exits 0 with no text); the child killed by a
  signal other than SIGKILL (a crash while parsing); unreadable output.
- raise: the child could not be spawned (``OSError``: EAGAIN, ENOMEM, ...);
  the child exited with a code other than 0 or the memory-limit code (it could
  not start or import, a broken image); the child died of a SIGKILL we did
  not send (we kill only on timeout and cancellation, so this is the
  container's OOM killer: transient, and a file that keeps causing it ends in
  the DLQ).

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

# Sizing, measured 2026-12-27 on CPython 3.12 (prod runs 3.13: ~5 MB lower
# VmPeak, ~10 MB higher RSS at the limit). The worker task is 512 MB,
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
# 90 s: in the worker image at 0.25 CPU, the near-maximal DOCX above took
# 25-27 s plus ~3.5 s of child start-up, and Fargate cores may be slower; a
# normal CV takes 4-8 s. Inside the 300 s SQS visibility timeout (a batch of
# hostile files can still outlast it; the tasks are idempotent).
_TIMEOUT_SECONDS = 90.0
# Same set as ``extraction.text``, kept here so the worker never imports pypdf.
_EXTRACTABLE = {"pdf", "docx"}
# ``-I``: no PYTHON* variables, no user site, no cwd on sys.path. Tests swap
# this for a stub that misbehaves on purpose.
_CHILD_COMMAND = (sys.executable, "-I", "-m", "rs_shared.extraction.child")
_MAX_STDERR_LINES = 20
_TOKEN_RE = re.compile(r"^[a-z][a-z0-9_]{0,63}(=[A-Za-z0-9_]{1,64})?$")
_EXIT_MEMORY_LIMIT = 3  # child.EXIT_MEMORY_LIMIT; not imported, to keep it light
_MAX_TEXT_BYTES = 1024 * 1024  # the child's text is capped at 50,000 chars
_CHILD_ENV = {"MALLOC_ARENA_MAX": "1", "LANG": "C.UTF-8"}


class CvExtractionError(RuntimeError):
    """Extraction failed for a reason that is not the file's: retry it."""


def _reasons(stderr: bytes) -> list[str]:
    """Log tokens the child reported, without repeats. Only bare words (and
    ``key=word``) are kept: anything else on stderr might be file content."""
    lines = stderr.decode("utf-8", "replace").splitlines()
    return list(dict.fromkeys(ln for ln in lines if _TOKEN_RE.match(ln)))[
        :_MAX_STDERR_LINES
    ]


def _signal_name(number: int) -> str:
    try:
        return signal.Signals(number).name
    except ValueError:  # e.g. a realtime signal
        return str(number)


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
    unsupported type, a file with no text, and a failure caused by the file.
    Never raises for a bad file (see the module docstring for what does
    raise); cancelling the caller kills the child.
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
            start_new_session=True,  # a terminal Ctrl-C reaches only the worker
        )
    except OSError as e:
        logger.warning("cv_extract_child_not_started", exc_info=True)
        raise CvExtractionError("cv extraction child could not be started") from e
    try:
        out, err = await asyncio.wait_for(proc.communicate(content), wait)
    except TimeoutError:
        logger.warning("cv_extract_timeout", extra={"ext": ext, "seconds": wait})
        return ""
    finally:
        # Also on cancellation of the caller: no child outlives the call.
        await _stop(proc)
    reasons = _reasons(err)
    code = proc.returncode
    if code != 0:
        logger.warning(
            "cv_extract_child_failed",
            extra={
                "ext": ext,
                "returncode": code,
                "signal": _signal_name(-code) if code < 0 else None,
                "reasons": reasons,
            },
        )
        foreign_kill = code == -signal.SIGKILL  # not ours: we kill on timeout only
        broken = code > 0 and code != _EXIT_MEMORY_LIMIT
        if foreign_kill or broken:
            raise CvExtractionError(f"cv extraction child failed (exit {code})")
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
