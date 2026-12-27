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
import zlib

from docx import Document
from pypdf import PageObject, PdfReader, apply_configuration
from pypdf.filters import ASCII85Decode, ASCIIHexDecode
from pypdf.generic import (
    ArrayObject,
    DictionaryObject,
    IndirectObject,
    StreamObject,
)

from rs_shared.extraction.docx_guard import docx_problem

logger = logging.getLogger(__name__)

# Resumes are well under this; cap defensively so a pathological file can't
# bloat parsed_text (the summary prompt takes only its first 3,000 chars).
_MAX_TEXT_CHARS = 50_000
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
    return collapsed[:_MAX_TEXT_CHARS]


# A PDF's cost is in its pages, not its size: 20,000 pages sharing one content
# stream are a 3 MB file that took extract_text to 943 MB and 47 s, and one
# page whose stream inflates to 50 MB ran past 5 minutes (the text operators
# cost superlinearly: 1 MB of them 0.6 s, 4 MB 10 s). Measured 2026-12-26 on
# pypdf 7.1.1. A CV's text is in its first pages, and only the first 3,000
# characters are summarized, so read at most this much and skip the rest.
_MAX_PDF_PAGES = 20
# pypdf builds every page object on the first page read (10 MB of shared-
# stream pages: 66,000 pages, 367 MB), whatever the cap below. Past this many
# page-tree entries it raises instead: not a CV.
_MAX_PDF_TREE_ENTRIES = 1_000
_MAX_PAGE_CONTENT_BYTES = 2 * 1024 * 1024
_MAX_PDF_CONTENT_BYTES = 4 * 1024 * 1024
_MAX_FORM_DEPTH = 4
# Text encodings some older producers put before the Flate stage: they expand
# at most 4x (ASCII85's "z"), so decoding them within the cap is bounded.
_TEXT_FILTERS = {"/ASCII85Decode": ASCII85Decode, "/ASCIIHexDecode": ASCIIHexDecode}


def _inflated_size(stream: StreamObject, cap: int) -> int:
    """The stream's decoded length, but never decoding more than ``cap + 1``
    bytes: measuring must not cost what it guards against. Measured: no
    filter, FlateDecode, and either after ASCII85/ASCIIHex (what content
    streams use). Any other chain (LZW, RunLength, ...) reads as over the cap:
    pypdf would decode it whole, up to 75 MB, and keep it."""
    filters = stream.get("/Filter")
    filters = filters.get_object() if filters is not None else None
    names = [] if filters is None else [str(f) for f in _as_list(filters)]
    data = stream._data  # the encoded bytes (pypdf keeps them until decoded)
    while names and names[0] in _TEXT_FILTERS:
        if len(data) > cap:  # decoded, at most 4x this
            return cap + 1
        try:
            data = _TEXT_FILTERS[names.pop(0)].decode(data)
        except Exception:
            return cap + 1
    if not names:
        return len(data)
    if names != ["/FlateDecode"]:
        return cap + 1
    try:
        return len(zlib.decompressobj().decompress(data, cap + 1))
    except zlib.error:
        return cap + 1


def _as_list(value: object) -> list[object]:
    return list(value) if isinstance(value, ArrayObject) else [value]


def _content_size(obj: object, cap: int) -> int:
    """Decoded length of a content stream, or of each stream in an array."""
    obj = obj.get_object() if isinstance(obj, IndirectObject) else obj
    if isinstance(obj, StreamObject):
        return _inflated_size(obj, cap)
    if isinstance(obj, ArrayObject):
        total = 0
        for item in obj:
            total += _content_size(item, cap - total)
            if total > cap:
                break
        return total
    return 0


def _form_size(resources: object, cap: int, depth: int, seen: set[int]) -> int:
    """Decoded length of the form XObjects the page draws (text can hide in
    them, and extract_text parses them too), nested up to a depth."""
    resources = resources.get_object() if resources is not None else None
    if depth > _MAX_FORM_DEPTH or not isinstance(resources, DictionaryObject):
        return 0
    xobjects = resources.get("/XObject")
    xobjects = xobjects.get_object() if xobjects is not None else None
    if not isinstance(xobjects, DictionaryObject):
        return 0
    total = 0
    for ref in xobjects.values():
        form = ref.get_object()
        if id(form) in seen or not isinstance(form, StreamObject):
            continue
        seen.add(id(form))
        if form.get("/Subtype") == "/Form":
            total += _inflated_size(form, cap - total)
            total += _form_size(form.get("/Resources"), cap - total, depth + 1, seen)
        if total > cap:
            break
    return total


def _page_content_size(page: PageObject, cap: int) -> int:
    """The page's text-bearing content, measured up to ``cap + 1`` bytes."""
    size = _content_size(page.get("/Contents"), cap)
    if size > cap:
        return size
    return size + _form_size(page.get("/Resources"), cap - size, 0, set())


def _extract_pdf(content: bytes) -> str:
    with apply_configuration(page_tree_maximum_entries=_MAX_PDF_TREE_ENTRIES):
        return _read_pdf_pages(PdfReader(io.BytesIO(content)))


def _read_pdf_pages(reader: PdfReader) -> str:
    parts: list[str] = []
    budget = _MAX_PDF_CONTENT_BYTES
    chars = 0
    for index, page in enumerate(reader.pages):
        if index >= _MAX_PDF_PAGES or chars >= _MAX_TEXT_CHARS:
            break
        cap = min(_MAX_PAGE_CONTENT_BYTES, budget)
        size = _page_content_size(page, cap)
        if size > cap:
            logger.warning(
                "cv_extract_pdf_page_skipped", extra={"page": index, "bytes": size}
            )
            continue
        budget -= size
        text = page.extract_text() or ""
        parts.append(text)
        chars += len(text)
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
    except MemoryError:
        # The child's address-space limit (see ``cv_extraction``): the file is
        # too big to read safely, the same outcome as a refusal.
        logger.warning("cv_extract_memory_limit", extra={"ext": normalized_ext})
        return ""
    except Exception:
        # Corrupt/encrypted file — don't fail the whole match run.
        logger.warning(
            "cv_extract_failed", extra={"ext": normalized_ext}, exc_info=True
        )
        return ""
    return _normalize(raw)
