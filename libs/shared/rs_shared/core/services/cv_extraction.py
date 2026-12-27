"""CV text extraction, for the CV summary.

Pure functions over bytes/models — no storage or network access (the task
layer fetches resume bytes via the storage provider and passes them in here),
mirroring the bytes-in style of ``file_validation.py``.

Language note: extraction preserves text verbatim (Hebrew, English, or mixed)
and only normalizes whitespace. Do NOT add language-specific cleaning — the
summary model is multilingual (see ``generation.py``).
"""

from __future__ import annotations

import io
import logging
import re

from docx import Document
from pypdf import PdfReader

from rs_shared.core.services.docx_guard import docx_problem

logger = logging.getLogger(__name__)

# Resumes are well under this; cap defensively so a pathological file can't
# bloat parsed_text (the summary prompt takes only its first 3,000 chars).
_MAX_TEXT_CHARS = 50_000
_WHITESPACE_RE = re.compile(r"\s+")

# Extensions we can extract. Legacy binary ``.doc`` is intentionally excluded:
# python-docx reads only the OOXML ``.docx`` format. ``.doc`` uploads are
# allowed by the upload path but skipped here (logged, no crash).
_EXTRACTABLE = {"pdf", "docx"}


def _normalize(text: str) -> str:
    """Collapse runs of whitespace and cap length, preserving all scripts.

    NUL chars become spaces first: some PDFs' font encodings make pypdf emit
    them, and Postgres text columns reject 0x00, so one NUL fails the whole
    ``parsed_text`` write and dead-letters ``match_candidate`` on every retry.
    A space (not deletion) keeps a NUL between two words from merging them.
    """
    collapsed = _WHITESPACE_RE.sub(" ", text.replace("\x00", " ")).strip()
    return collapsed[:_MAX_TEXT_CHARS]


def _extract_pdf(content: bytes) -> str:
    reader = PdfReader(io.BytesIO(content))
    parts = [page.extract_text() or "" for page in reader.pages]
    return "\n".join(parts)


class UnsafeDocxError(ValueError):
    """The DOCX would be unsafe to inflate (``docx_guard``)."""


def _extract_docx(content: bytes) -> str:
    # Again here, not only at upload: files stored before the upload check
    # existed reach this too, and python-docx inflates every member in memory.
    problem = docx_problem(content)
    if problem is not None:
        raise UnsafeDocxError(problem)
    document = Document(io.BytesIO(content))
    return "\n".join(p.text for p in document.paragraphs)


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
    except Exception:
        # Corrupt/encrypted file — don't fail the whole match run.
        logger.warning(
            "cv_extract_failed", extra={"ext": normalized_ext}, exc_info=True
        )
        return ""
    return _normalize(raw)
