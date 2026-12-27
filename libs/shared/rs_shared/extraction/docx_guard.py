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
CV a few MB with images. XML is what costs memory, about 20-24 MB of RSS per
MB depending on its shape (measured), so it has its own, lower cap.

Which parts are XML is decided the way python-docx decides, by content type
(``[Content_Types].xml``: an Override for the part, else the Default for its
extension), never by name: python-docx follows the relationships, so an 18 MB
main part stored as ``word/document.bin`` or ``word/media/image1.png`` beside
a decoy ``document.xml`` is still parsed as the document. A part with no type
counts as XML. The one exception is relationship files: python-docx reads
``<dir>/_rels/<name>.rels`` by name and parses it whatever its type says, so
every ``*.rels`` member counts as XML.

Used at upload (``is_valid_document_magic_bytes``) and again before
extraction, for files stored before this check existed. Pure, bytes in.
"""

import codecs
import io
import posixpath
import zipfile
from xml.etree import ElementTree

MAX_ENTRIES = 500
MAX_TOTAL_BYTES = 20 * 1024 * 1024
MAX_XML_BYTES = 5 * 1024 * 1024
MAX_RATIO = 100
# Ratios mean something only on a big member: small XML parts legitimately
# compress well, and the totals above bound the small ones anyway.
_RATIO_FLOOR = 1024 * 1024
_CONTENT_TYPES = "[Content_Types].xml"
# Word's is about 2 KB; parsed in full, so bounded on its own.
_MAX_CONTENT_TYPES_BYTES = 64 * 1024
_MAIN_PART = "word/document.xml"
_DOCX_MAIN = (
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"
)
# A macro-enabled document (.docm) renamed to .docx.
_MACRO_MARKERS = ("macroenabled", "vbaproject")
_INFLATE_OK = (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED)
_WIDE_BOMS = (
    codecs.BOM_UTF16_LE,
    codecs.BOM_UTF16_BE,
    codecs.BOM_UTF32_LE,
    codecs.BOM_UTF32_BE,
)
_NS = "{http://schemas.openxmlformats.org/package/2006/content-types}"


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


def _content_types(raw: bytes) -> tuple[dict[str, str], dict[str, str]] | None:
    """``(defaults by extension, overrides by part name)``, lower-cased, or
    None when it isn't a plain content-types document. A DTD is refused
    before parsing: nothing in a real one needs it, and entities are how XML
    turns a few KB into gigabytes. The check is on raw bytes, so anything that
    isn't plain ASCII-compatible text (a UTF-16/32 BOM, NUL bytes) is refused:
    expat would decode it and the substring check would never see the DTD.
    (defusedxml is not a dependency.)"""
    if raw.startswith(_WIDE_BOMS) or b"\x00" in raw:
        return None
    if b"<!DOCTYPE" in raw or b"<!ENTITY" in raw:
        return None
    try:
        root = ElementTree.fromstring(raw)
    except ElementTree.ParseError:
        return None
    defaults = {
        el.get("Extension", "").lower(): el.get("ContentType", "").lower()
        for el in root.iter(f"{_NS}Default")
    }
    overrides = {
        el.get("PartName", "").lower(): el.get("ContentType", "").lower()
        for el in root.iter(f"{_NS}Override")
    }
    return defaults, overrides


def _xml_bytes(
    infos: list[zipfile.ZipInfo], defaults: dict[str, str], overrides: dict[str, str]
) -> int:
    """Declared size of every part python-docx may parse as XML."""
    total = 0
    for info in infos:
        if info.is_dir():
            continue
        name = info.filename.lower()
        ext = posixpath.splitext(name)[1].lstrip(".")
        content_type = overrides.get("/" + name) or defaults.get(ext)
        # python-docx finds relationship files by name, never by content
        # type, so a .rels typed as an image still gets parsed.
        if (
            name.endswith(".rels")
            or content_type is None
            or content_type.endswith("xml")
        ):
            total += info.file_size
    return total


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
        names = {i.filename for i in infos}
        if _CONTENT_TYPES not in names or _MAIN_PART not in names:
            return "not_a_docx"
        if archive.getinfo(_CONTENT_TYPES).file_size > _MAX_CONTENT_TYPES_BYTES:
            return "content_types"
        try:
            raw = archive.read(_CONTENT_TYPES)
        except (zipfile.BadZipFile, ValueError, OSError):
            return "not_a_zip"
    parsed = _content_types(raw)
    if parsed is None:
        return "content_types"
    defaults, overrides = parsed
    types = [*defaults.values(), *overrides.values()]
    if any(marker in t for t in types for marker in _MACRO_MARKERS):
        return "macros"
    if _DOCX_MAIN not in overrides.values():
        return "not_a_docx"
    if _xml_bytes(infos, defaults, overrides) > MAX_XML_BYTES:
        return "xml_size"
    return None
