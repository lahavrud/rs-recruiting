"""Entry point of the CV extraction child process (``python -m``).

``cv_extraction.extract_text`` starts this with the file's extension and the
address-space limit in bytes as arguments, the file on stdin, and reads the
extracted text from stdout. The limit is set before anything heavy is
imported, so it covers the parsers too.

stdout carries only the text. Whatever else is printed is sent to stderr, and
the only stderr lines the parent trusts are bare log-message tokens (see
``_TokenHandler``): never CV content.
"""

from __future__ import annotations

import ctypes
import logging
import os
import resource
import signal
import sys


class _TokenHandler(logging.Handler):
    """Writes each record's message (a fixed snake_case token) to stderr,
    without its extras or traceback, which can carry parts of the file."""

    def emit(self, record: logging.LogRecord) -> None:
        os.write(2, record.getMessage().encode()[:80] + b"\n")


def _die_with_parent() -> None:
    """Linux: SIGKILL this process when the worker goes away (it was
    OOM-killed, say), so no extraction outlives it."""
    try:
        libc = ctypes.CDLL(None, use_errno=True)
        libc.prctl(1, signal.SIGKILL)  # PR_SET_PDEATHSIG
    except Exception:
        pass


def main(argv: list[str]) -> int:
    ext, limit = argv[1], int(argv[2])
    _die_with_parent()
    resource.setrlimit(resource.RLIMIT_AS, (limit, limit))

    out_fd = os.dup(1)
    sys.stdout = sys.stderr  # a stray print can't corrupt the result

    from rs_shared.extraction.text import extract_text

    logging.getLogger("pypdf").setLevel(logging.CRITICAL)  # chatty on bad files
    handler = _TokenHandler(level=logging.WARNING)
    logging.getLogger("rs_shared").addHandler(handler)
    text = extract_text(sys.stdin.buffer.read(), ext)
    with os.fdopen(out_fd, "wb") as out:
        out.write(text.encode())
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
