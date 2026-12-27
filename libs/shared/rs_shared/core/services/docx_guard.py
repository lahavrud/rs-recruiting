"""Is this ZIP a Word document that is safe to inflate?

A DOCX is a ZIP, and python-docx inflates every member into memory. A 289 KB
upload whose members declare hundreds of MB took ``extract_text`` to 612 MB
(measured 2026-12-26) and the worker, which has 512 MB, was OOM-killed on
every SQS redelivery. This reads only the central directory (and the small
``[Content_Types].xml``) and refuses before anything big is inflated.

The declared sizes can be trusted as a bound: ``zipfile`` truncates a member's
output at its declared ``file_size`` (and python-docx reads through
``zipfile``), and only STORED and DEFLATED members are accepted, the two that
inflate in bounded chunks. Word writes nothing else.

The caps, against CVs: Word's own default parts are about 1 MB of XML, a long
CV a few MB with images. XML is what costs memory, about 20 MB of RSS per MB
of short paragraphs (measured), so it has its own, lower cap.

Used at upload (``is_valid_document_magic_bytes``) and again before
extraction, for files stored before this check existed. Pure, bytes in.
"""

import io
import zipfile

MAX_ENTRIES = 500
MAX_TOTAL_BYTES = 20 * 1024 * 1024
MAX_XML_BYTES = 5 * 1024 * 1024
MAX_RATIO = 100
# Ratios mean something only on a big member: small XML parts legitimately
# compress well, and the totals above bound the small ones anyway.
_RATIO_FLOOR = 1024 * 1024
_CONTENT_TYPES = "[Content_Types].xml"
_MAIN_PART = "word/document.xml"
_DOCX_MAIN = b"wordprocessingml.document.main+xml"
# A macro-enabled document (.docm) renamed to .docx.
_MACRO_MARKERS = (b"macroEnabled", b"vbaProject")
_INFLATE_OK = (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED)


def _is_xml(name: str) -> bool:
    return name.endswith((".xml", ".rels"))


def _member_problem(info: zipfile.ZipInfo) -> str | None:
    if info.compress_type not in _INFLATE_OK:
        return "compression"
    if info.flag_bits & 0x1:
        return "encrypted"
    if "vbaproject" in info.filename.lower():
        return "macros"
    ratio = info.file_size / max(info.compress_size, 1)
    if info.file_size > _RATIO_FLOOR and ratio > MAX_RATIO:
        return "ratio"
    return None


def docx_problem(data: bytes) -> str | None:
    """Why ``data`` is not a safe DOCX (a short reason for logs), or None."""
    try:
        archive = zipfile.ZipFile(io.BytesIO(data))
    except (zipfile.BadZipFile, ValueError):
        return "not_a_zip"
    with archive:
        infos = archive.infolist()
        if len(infos) > MAX_ENTRIES:
            return "entries"
        for info in infos:
            problem = _member_problem(info)
            if problem:
                return problem
        if sum(i.file_size for i in infos) > MAX_TOTAL_BYTES:
            return "total_size"
        if sum(i.file_size for i in infos if _is_xml(i.filename)) > MAX_XML_BYTES:
            return "xml_size"
        names = {i.filename for i in infos}
        if _CONTENT_TYPES not in names or _MAIN_PART not in names:
            return "not_a_docx"
        try:
            content_types = archive.read(_CONTENT_TYPES)
        except (zipfile.BadZipFile, ValueError, OSError):
            return "not_a_zip"
    if any(marker in content_types for marker in _MACRO_MARKERS):
        return "macros"
    if _DOCX_MAIN not in content_types:
        return "not_a_docx"
    return None
