"""Magic byte validation for uploaded files.

Verifies that the actual file content matches the declared file type,
preventing extension-spoofing attacks (e.g. renaming malware.exe to resume.pdf).

Pure, framework-free functions over bytes — no FastAPI. The HTTP-facing upload
guard (`UploadFile` → bytes, size/MIME checks raising `HTTPException`) lives in
`services/api/rs_api/api/uploads.py` so the worker never imports the web stack.
"""

import logging
import re
import unicodedata

from rs_shared.core.services.docx_guard import docx_problem

logger = logging.getLogger(__name__)

_JPEG = b"\xff\xd8\xff"
_PNG = b"\x89PNG\r\n\x1a\n"
_GIF87 = b"GIF87a"
_GIF89 = b"GIF89a"
_PDF = b"%PDF"
_DOC = b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"
_DOCX_ZIP = b"PK\x03\x04"

_IMAGE_SIGNATURES: dict[str, list[bytes]] = {
    "image/jpeg": [_JPEG],
    "image/png": [_PNG],
    "image/gif": [_GIF87, _GIF89],
    "image/webp": [],  # handled separately (RIFF....WEBP structure)
}


def is_valid_image_magic_bytes(data: bytes, declared_mime: str) -> bool:
    """Return True if the file header matches the declared image MIME type."""
    if not data:
        return False
    if declared_mime == "image/webp":
        return len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP"
    sigs = _IMAGE_SIGNATURES.get(declared_mime, [])
    return any(data.startswith(sig) for sig in sigs)


def is_valid_document_magic_bytes(data: bytes, extension: str) -> bool:
    """Return True if the file header matches the declared document extension."""
    if not data:
        return False
    if extension == "pdf":
        return data.startswith(_PDF)
    if extension == "doc":
        return data.startswith(_DOC)
    if extension == "docx":
        if not data.startswith(_DOCX_ZIP):
            return False
        # A ZIP header says nothing about what's inside: a zip bomb, a
        # macro-enabled .docm or any other archive would pass it alone.
        problem = docx_problem(data)
        if problem is not None:
            logger.warning("docx_rejected", extra={"reason": problem})
            return False
        return True
    return False


# Matches ``CandidateMeUpdate.resume_filename``'s max_length, so a label taken
# from an upload is never refused when a PATCH submits it back.
MAX_DISPLAY_FILENAME_LEN = 100
_PATH_SEPARATORS = re.compile(r"[\\/]")
# Refused in a rename (``CandidateMeUpdate.resume_filename``), so a cleaned
# label never holds them: the label must survive being PATCHed back.
UNSAFE_FILENAME_CHARS = '<>:"|?*'
_DOT_RUNS = re.compile(r"\.{2,}")


def has_invisible_chars(name: str) -> bool:
    """Whether ``name`` holds control or format characters (Unicode ``C*``):
    NUL and newlines, and the bidi overrides and isolates (U+202A-U+202E,
    U+2066-U+2069) that make ``cv<U+202E>fdp.exe`` read as ``cvexe.pdf``."""
    return any(unicodedata.category(ch).startswith("C") for ch in name)


def clean_display_filename(name: str) -> str:
    """An uploaded file's name, made safe to show and to put in a header.

    The storage key never comes from it; this is only the label the admin and
    the candidate see. Drops any path, control and format characters (see
    ``has_invisible_chars``) and the characters a rename refuses, collapses
    whitespace and runs of dots, and caps the length while keeping the
    extension. Never empty: falls back to ``resume``. A label it returns is
    always accepted back by a rename PATCH.
    """
    name = unicodedata.normalize("NFC", name)
    name = _PATH_SEPARATORS.split(name)[-1]
    name = "".join(
        ch
        for ch in name
        if not unicodedata.category(ch).startswith("C")
        and ch not in UNSAFE_FILENAME_CHARS
    )
    name = " ".join(name.split())
    if not name or name.startswith("."):
        name = "resume" + name
    if len(name) > MAX_DISPLAY_FILENAME_LEN:
        if "." in name:
            base_name, ext = name.rsplit(".", 1)
            suffix = "." + ext[: MAX_DISPLAY_FILENAME_LEN // 2]
            name = base_name[: MAX_DISPLAY_FILENAME_LEN - len(suffix)] + suffix
        else:
            name = name[:MAX_DISPLAY_FILENAME_LEN]
    # Last, so a cut can't leave one either: a rename refuses "..".
    return _DOT_RUNS.sub(".", name)
