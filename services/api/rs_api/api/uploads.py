"""HTTP upload guard — the FastAPI-facing wrapper over file validation.

Lives in the API layer (not `core/services/file_validation.py`) so the domain
stays framework-free: the worker never handles `UploadFile`, so pulling FastAPI
into the shared validation module would needlessly bloat the worker image. The
pure, bytes-in magic-byte checks remain in `core/services/file_validation.py`
and are shared by both services.
"""

from fastapi import HTTPException, UploadFile

from rs_shared.services.utils.resume_upload import (
    RESUME_EXTENSIONS,
    RESUME_MAX_BYTES,
    resume_extension,
)


async def read_upload(file: UploadFile, max_bytes: int) -> bytes:
    """The file's bytes, reading at most one byte past ``max_bytes``.

    Raises HTTPException 413 when it is larger. Starlette has already spooled
    the part (to disk past 1 MB), so the bound is on what reaches memory: a
    body bigger than the limit is never read whole, whatever sits in front.
    """
    if file.size is not None and file.size > max_bytes:
        raise HTTPException(status_code=413, detail="file_too_large")
    content = await file.read(max_bytes + 1)
    if len(content) > max_bytes:
        raise HTTPException(status_code=413, detail="file_too_large")
    return content


async def validate_upload(
    file: UploadFile,
    allowed_types: set[str] | frozenset[str],
    max_bytes: int,
) -> bytes:
    """Validate content type and size; return file bytes on success.

    For images, whose magic-byte check is against the declared type, so a
    lie there fails it. Raises HTTPException 422 for a disallowed MIME type,
    413 for an oversized file.
    """
    if file.content_type not in allowed_types:
        raise HTTPException(status_code=422, detail="unsupported_file_type")
    return await read_upload(file, max_bytes)


async def read_resume_upload(file: UploadFile) -> bytes:
    """A CV's bytes, gated on its extension (422) and size (413).

    The client's Content-Type plays no part: it is the client's to choose,
    and a ``.doc`` sent as ``application/pdf`` once got through. The service
    then checks the bytes against the extension (``validate_and_upload_resume``).
    """
    if resume_extension(file.filename or "") not in RESUME_EXTENSIONS:
        raise HTTPException(status_code=422, detail="unsupported_file_type")
    return await read_upload(file, RESUME_MAX_BYTES)
