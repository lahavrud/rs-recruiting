"""The HTTP upload guard: bounded reads, and what decides a CV's type."""

import io
from unittest.mock import AsyncMock

import pytest
from fastapi import HTTPException, UploadFile
from starlette.datastructures import Headers

from rs_api.api.uploads import read_resume_upload, read_upload, validate_upload
from rs_shared.services.utils.resume_upload import RESUME_MAX_BYTES

_OLE = b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1" + b"\x00" * 100


def _upload(data: bytes, filename: str, mime: str, size: int | None = None):
    return UploadFile(
        file=io.BytesIO(data),
        filename=filename,
        headers=Headers({"content-type": mime}),
        size=size,
    )


@pytest.mark.asyncio
async def test_read_upload_returns_a_file_at_the_limit():
    assert await read_upload(_upload(b"x" * 10, "a.pdf", "x"), 10) == b"x" * 10


@pytest.mark.asyncio
async def test_read_upload_never_reads_past_one_byte_over_the_limit():
    upload = _upload(b"x" * 1000, "a.pdf", "x")
    upload.read = AsyncMock(wraps=upload.read)  # type: ignore[method-assign]
    with pytest.raises(HTTPException) as exc:
        await read_upload(upload, 10)
    assert exc.value.status_code == 413
    upload.read.assert_awaited_once_with(11)


@pytest.mark.asyncio
async def test_read_upload_refuses_a_known_size_without_reading():
    upload = _upload(b"x", "a.pdf", "x", size=11)
    upload.read = AsyncMock()  # type: ignore[method-assign]
    with pytest.raises(HTTPException) as exc:
        await read_upload(upload, 10)
    assert exc.value.status_code == 413
    upload.read.assert_not_awaited()


@pytest.mark.asyncio
async def test_validate_upload_still_gates_images_on_their_type():
    with pytest.raises(HTTPException) as exc:
        await validate_upload(_upload(b"x", "a.png", "text/html"), {"image/png"}, 10)
    assert exc.value.status_code == 422


@pytest.mark.asyncio
async def test_a_doc_is_refused_whatever_its_declared_type():
    """The reviewer's probe: an OLE ``.doc`` declared ``application/pdf``
    used to be stored. The extension decides, not the header."""
    with pytest.raises(HTTPException) as exc:
        await read_resume_upload(_upload(_OLE, "cv.doc", "application/pdf"))
    assert exc.value.status_code == 422
    assert exc.value.detail == "unsupported_file_type"


@pytest.mark.asyncio
@pytest.mark.parametrize("name", ["cv.docm", "cv.html", "cv.svg", "cv", ""])
async def test_only_pdf_and_docx_extensions(name):
    with pytest.raises(HTTPException) as exc:
        await read_resume_upload(_upload(b"%PDF-1.4", name, "application/pdf"))
    assert exc.value.status_code == 422


@pytest.mark.asyncio
async def test_a_cv_is_not_judged_by_its_declared_type():
    """Some browsers send ``application/octet-stream`` for a real PDF."""
    data = b"%PDF-1.4 hello"
    upload = _upload(data, "CV.PDF", "application/octet-stream")
    assert await read_resume_upload(upload) == data


@pytest.mark.asyncio
async def test_a_cv_over_the_limit_is_413():
    upload = _upload(b"x" * (RESUME_MAX_BYTES + 1), "cv.pdf", "application/pdf")
    with pytest.raises(HTTPException) as exc:
        await read_resume_upload(upload)
    assert exc.value.status_code == 413
