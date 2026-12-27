"""CV text extraction, for the CV summary (in-process, synchronous).

Pure functions over bytes/models — no storage or network access (the task
layer fetches resume bytes via the storage provider and passes them in here),
mirroring the bytes-in style of ``file_validation.py``.

Do not call this from the worker or the API: use
``rs_shared.core.services.cv_extraction.extract_text``, which runs this in a
memory- and time-limited child process. This package deliberately imports
nothing from ``rs_shared.core`` (whose ``__init__`` pulls in the database
stack), so the child stays small.

Language note: extraction preserves text verbatim (Hebrew, English, or mixed)
and only normalizes whitespace. Do NOT add language-specific cleaning — the
summary model is multilingual (see ``generation.py``).
"""

from __future__ import annotations

import io
import logging
import re

from rs_shared.extraction.docx_guard import docx_problem

logger = logging.getLogger(__name__)

# Resumes are well under this; cap defensively so a pathological file can't
# bloat parsed_text (the summary prompt takes only its first 3,000 chars).
MAX_TEXT_CHARS = 50_000
_WHITESPACE_RE = re.compile(r"\s+")

# Extensions we can extract. Legacy binary ``.doc`` is excluded: python-docx
# reads only OOXML. Uploads refuse ``.doc`` now, but older ones are still
# stored and reach this (skipped, logged, no crash).
_EXTRACTABLE = {"pdf", "docx"}


def _normalize(text: str) -> str:
    """Collapse runs of whitespace and cap length, preserving all scripts.

    NUL chars become spaces first: some PDFs' font encodings make pypdf emit
    them, and Postgres text columns reject 0x00, so one NUL fails the whole
    ``parsed_text`` write and dead-letters ``match_candidate`` on every retry.
    A space (not deletion) keeps a NUL between two words from merging them.
    """
    collapsed = _WHITESPACE_RE.sub(" ", text.replace("\x00", " ")).strip()
    return collapsed[:MAX_TEXT_CHARS]


class UnsafeDocxError(ValueError):
    """The DOCX would be unsafe to inflate (``docx_guard``)."""


def _extract_pdf(content: bytes) -> str:
    from rs_shared.extraction.pdf import extract_pdf  # lazy: see pdf.py

    return extract_pdf(content)


def _extract_docx(content: bytes) -> str:
    # Again here, not only at upload: files stored before the upload check
    # existed reach this too, and python-docx inflates every member in memory.
    problem = docx_problem(content)
    if problem is not None:
        raise UnsafeDocxError(problem)
    from docx import Document  # lazy: a PDF never pays for python-docx's import

    document = Document(io.BytesIO(content))
    return "\n".join(p.text for p in document.paragraphs)


def load_parser(ext: str) -> None:
    """Import the parser for ``ext``, and only that one (a DOCX never pays for
    pypdf's import).

    The child calls this before it reads the file, outside ``extract_text``'s
    error handling: a parser that can't be imported is a broken image or a
    limit set too low, not a bad file, so it must fail the child (and the
    worker retries) instead of reading as "this file has no text".

    The codecs the parsers import lazily for most files are loaded here too:
    left to the parse, a codec that can't be imported reads as "no text" for
    every such file (pypdf decodes text strings and font maps with
    UTF-16-BE and charmap; zipfile decodes DOCX member names with cp437).
    """
    normalized_ext = ext.lower().lstrip(".")
    if normalized_ext == "pdf":
        import encodings.charmap  # noqa: F401
        import encodings.utf_16_be  # noqa: F401

        import rs_shared.extraction.pdf  # noqa: F401
    elif normalized_ext == "docx":
        import encodings.cp437  # noqa: F401

        import docx  # noqa: F401


def extract_text(content: bytes, ext: str) -> str:
    """Extract plain text from a resume file's bytes.

    ``ext`` is the bare extension (no dot), case-insensitive. Returns ``""``
    for unsupported types (e.g. legacy ``.doc``) or when extraction yields
    nothing — callers treat empty text as "nothing to summarize" and skip.
    """
    normalized_ext = ext.lower().lstrip(".")
    if normalized_ext not in _EXTRACTABLE:
        logger.info("cv_extract_unsupported_ext", extra={"ext": normalized_ext})
        return ""
    try:
        raw = (
            _extract_pdf(content) if normalized_ext == "pdf" else _extract_docx(content)
        )
    except UnsafeDocxError as e:
        # Not inflated: no text, so no summary, and the task still acks (a
        # raise would only redeliver the same file to the same refusal).
        logger.warning("cv_extract_unsafe_docx", extra={"reason": str(e)})
        return ""
    except MemoryError:
        # The child's address-space limit (see ``cv_extraction``): the file is
        # too big to read safely, the same outcome as a refusal.
        logger.warning("cv_extract_memory_limit", extra={"ext": normalized_ext})
        return ""
    except Exception as e:
        # Corrupt/encrypted file — don't fail the whole match run.
        logger.warning(
            "cv_extract_failed",
            extra={"ext": normalized_ext, "exc_type": type(e).__name__},
            exc_info=True,
        )
        return ""
    return _normalize(raw)
