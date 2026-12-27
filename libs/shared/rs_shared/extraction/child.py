"""Entry point of the CV extraction child process (``python -m``).

``cv_extraction.extract_text`` starts this with the file's extension and the
address-space limit in bytes as arguments, the file on stdin, and reads the
extracted text from stdout. The limit is set before anything heavy is
imported, so it covers the parsers too.

stdout carries only the text. Whatever else is printed is sent to stderr, and
the only stderr lines the parent trusts are bare tokens (see
``_TokenHandler``): never CV content.

Exit codes (the parent's contract, see ``cv_extraction``): 0 means the child
ran and wrote the text (empty when the file is unreadable or refused);
``EXIT_MEMORY_LIMIT`` means the address-space limit was hit. Anything else
(an uncaught error, a failed import) means the child itself is broken.
"""

from __future__ import annotations

import ctypes
import logging
import os
import resource
import signal
import sys

EXIT_MEMORY_LIMIT = 3
# Extras of a log record that are fixed words (a DOCX guard reason, an
# exception class name), safe to relay as ``key=value``. All other extras and
# every traceback can carry parts of the file and are dropped.
_RELAYED_EXTRAS = ("reason", "exc_type")


class _TokenHandler(logging.Handler):
    """Writes each record's message (a fixed snake_case token) to stderr,
    plus the relayed extras, without any traceback."""

    def emit(self, record: logging.LogRecord) -> None:
        lines = [record.getMessage()]
        for key in _RELAYED_EXTRAS:
            if key in record.__dict__:
                lines.append(f"{key}={record.__dict__[key]}")
        os.write(2, "".join(f"{line[:80]}\n" for line in lines).encode())


def _die_with_parent() -> None:
    """Linux: SIGKILL this process when the worker goes away (it was
    OOM-killed, say), so no extraction outlives it."""
    try:
        libc = ctypes.CDLL(None, use_errno=True)
        libc.prctl(1, signal.SIGKILL)  # PR_SET_PDEATHSIG
    except Exception:
        pass


def _run(ext: str) -> int:
    out_fd = os.dup(1)
    os.dup2(2, 1)  # a stray print, even from C code, can't corrupt the result
    sys.stdout = sys.stderr

    from rs_shared.extraction.text import extract_text

    logging.getLogger("pypdf").setLevel(logging.CRITICAL)  # chatty on bad files
    handler = _TokenHandler(level=logging.WARNING)
    logging.getLogger("rs_shared").addHandler(handler)
    text = extract_text(sys.stdin.buffer.read(), ext)
    with os.fdopen(out_fd, "wb") as out:
        # "replace": a lone surrogate from a malformed text map must not crash the
        # child (exit 1 reads as a fault and is retried); it becomes "?".
        out.write(text.encode("utf-8", "replace"))
    return 0


def main(argv: list[str]) -> int:
    ext, limit = argv[1], int(argv[2])
    _die_with_parent()
    resource.setrlimit(resource.RLIMIT_AS, (limit, limit))
    # Before the file is read, and outside the handling below: a failure to
    # import the parser (even a MemoryError) is the child's, not the file's,
    # so it exits 1 and the worker retries it as a fault. No file content has
    # been read yet, so naming the exception class is safe.
    try:
        from rs_shared.extraction.text import load_parser

        load_parser(ext)
    except Exception as e:
        os.write(
            2, f"cv_extract_parser_unavailable\nexc_type={type(e).__name__}\n".encode()
        )
        raise
    try:
        return _run(ext)
    except MemoryError:  # past the limit before extraction could catch it
        os.write(2, b"cv_extract_memory_limit\n")
        return EXIT_MEMORY_LIMIT


if __name__ == "__main__":
    sys.exit(main(sys.argv))
