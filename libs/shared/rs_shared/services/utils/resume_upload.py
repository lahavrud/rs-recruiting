"""Resume file validation + storage upload — shared by the apply flows.

A pure primitive over ``core.services`` (magic-byte validation + storage). Lives
in the kernel so both the public and candidate apply services use it without one
importing the other (see the ``independence`` import-linter contract).
"""

import hashlib
import logging
from logging import Logger

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from rs_shared.core.infrastructure.storage_helpers import delete_file_best_effort
from rs_shared.core.infrastructure.transactions import (
    defer_after_commit,
    defer_on_rollback,
)
from rs_shared.core.services.file_validation import is_valid_document_magic_bytes
from rs_shared.core.services.storage import StorageProvider
from rs_shared.models import Application, CandidateProfile

_logger = logging.getLogger(__name__)

# What a CV may be, decided by the extension and then the bytes, never by the
# client's Content-Type. No legacy .doc: it is an OLE container that can carry
# macros, and nothing extracts its text. Files already stored as .doc stay
# downloadable (``_resume_streaming``).
RESUME_EXTENSIONS = frozenset({".pdf", ".docx"})
RESUME_MAX_BYTES = 10 * 1024 * 1024  # 10 MB
_MIME_BY_EXT = {
    "pdf": "application/pdf",
    "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
}


def resume_extension(filename: str) -> str:
    """The lower-case extension with its dot (``".pdf"``), or ``""``."""
    return "." + filename.lower().rsplit(".", 1)[-1] if "." in filename else ""


async def validate_and_upload_resume(
    resume_file: bytes,
    resume_filename: str,
    storage: StorageProvider,
) -> tuple[str, str]:
    """Validate resume file (type, size, magic bytes) and upload it.

    Returns ``(storage_key, sha256_hex)``. Raises ``ValueError`` on any
    validation failure so callers can map the error consistently; nothing is
    uploaded then.

    Must run inside ``transactional()``: if the request fails after the upload
    (already applied, a lock or erase it lost, any later error), the transaction
    rolls back and the file is deleted, since no row will ever point at it.
    Call it after the caller's own checks where it can, so a rejected request
    never uploads at all.
    """
    dotted = resume_extension(resume_filename)
    if dotted not in RESUME_EXTENSIONS:
        raise ValueError(f"Invalid file type. Allowed: PDF, DOCX. Got: {dotted}")
    ext = dotted[1:]
    if len(resume_file) > RESUME_MAX_BYTES:
        raise ValueError(
            f"File size exceeds maximum of 10MB. Got: {len(resume_file)} bytes"
        )
    if not is_valid_document_magic_bytes(resume_file, ext):
        raise ValueError("Resume file content does not match the declared file type")

    # From the validated extension, never the client's header.
    content_type = _MIME_BY_EXT[ext]
    storage_key = await storage.upload_file(
        file_content=resume_file,
        # Only the validated extension reaches the key (the provider adds a
        # uuid): a name like ``a/b.pdf`` once made ``resumes/a/<uuid>.pdf``.
        file_name=f"resumes/cv{dotted}",
        content_type=content_type,
    )
    defer_on_rollback(
        lambda: delete_file_best_effort(
            storage, storage_key, _logger, context="upload of a failed request"
        )
    )
    return storage_key, hashlib.sha256(resume_file).hexdigest()


async def resume_file_in_use(key: str, session: AsyncSession) -> bool:
    """Whether any application or profile points at this stored CV."""
    apps = await session.scalar(
        select(func.count()).where(Application.resume_path == key)  # pyright: ignore[reportArgumentType]
    )
    profiles = await session.scalar(
        select(func.count()).where(CandidateProfile.resume_path == key)  # pyright: ignore[reportArgumentType]
    )
    return bool(apps) or bool(profiles)


async def discard_resume_file(
    key: str,
    storage: StorageProvider,
    session: AsyncSession,
    *,
    logger: Logger,
    context: str,
) -> None:
    """Delete a replaced CV file after commit, unless a row still uses it.

    One file is often shared: a first application and the profile it created
    point at the same key, and a signed-in candidate's later applications
    reuse the profile's. Replacing the CV on one of them must not delete the
    file under the others. Call it after the row has moved to its new file
    (the query autoflushes that change). Must run inside ``transactional()``.
    """
    if await resume_file_in_use(key, session):
        return
    defer_after_commit(
        lambda: delete_file_best_effort(storage, key, logger, context=context)
    )


async def candidate_resume_keys(
    candidate_id: int, profile_resume_path: str | None, session: AsyncSession
) -> list[str]:
    """Every stored CV a candidate holds: the profile's and each application's.

    An application can hold its own file (a signed-in apply with a new
    upload, an edit, an admin replace), so the profile's path alone misses
    them. Read before the rows are cleared or deleted.
    """
    snapshots = await session.scalars(
        select(Application.resume_path).where(
            Application.candidate_id == candidate_id,  # pyright: ignore[reportArgumentType]
            Application.resume_path.is_not(None),  # type: ignore[union-attr]
        )
    )
    keys = {key for key in snapshots if key}
    if profile_resume_path:
        keys.add(profile_resume_path)
    return sorted(keys)


async def discard_resume_files(
    keys: list[str],
    storage: StorageProvider,
    session: AsyncSession,
    *,
    logger: Logger,
    context: str,
) -> None:
    """``discard_resume_file`` for each key: after commit, unless still in use.

    For erasing a candidate: call it once their rows no longer point at the
    keys, so a file another candidate's row uses stays and a rollback never
    leaves a row pointing at a deleted file.
    """
    for key in keys:
        await discard_resume_file(key, storage, session, logger=logger, context=context)
