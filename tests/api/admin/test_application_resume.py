"""Integration tests for PUT /api/admin/applications/{id}/resume."""

from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from httpx import AsyncClient

from rs_shared.models import Application

_PDF = b"%PDF-1.4" + b"\x00" * 50
_URL = "/api/admin/applications/{}/resume"


def _storage() -> MagicMock:
    storage = MagicMock()
    storage.upload_file = AsyncMock(return_value="resumes/fixed.pdf")
    storage.delete_file = AsyncMock(return_value=True)
    return storage


def _put(client: AsyncClient, app_id: int, data: bytes, mime: str, name="fixed.pdf"):
    return client.put(_URL.format(app_id), files={"resume": (name, data, mime)})


@pytest.mark.asyncio
async def test_replaces_the_cv_and_answers_with_the_application(
    admin_client: AsyncClient, application: Application
):
    with (
        patch(
            "rs_api.api.admin.application_resume.get_storage_provider",
            return_value=_storage(),
        ),
        patch("rs_shared.core.tasks.enqueue_match_candidate_task", new=AsyncMock()),
    ):
        resp = await _put(admin_client, application.id, _PDF, "application/pdf")  # pyright: ignore[reportArgumentType]
    assert resp.status_code == 200
    body = resp.json()
    assert body["id"] == application.id
    assert body["resume_path"] == "resumes/fixed.pdf"
    assert body["candidate"]["resume_path"] == "resumes/fixed.pdf"


@pytest.mark.asyncio
async def test_unsupported_type_is_422(
    admin_client: AsyncClient, application: Application
):
    resp = await _put(admin_client, application.id, b"hello", "text/plain", "cv.txt")  # pyright: ignore[reportArgumentType]
    assert resp.status_code == 422
    assert resp.json()["detail"] == "unsupported_file_type"


@pytest.mark.asyncio
async def test_bytes_that_do_not_match_the_type_are_400(
    admin_client: AsyncClient, application: Application
):
    with patch(
        "rs_api.api.admin.application_resume.get_storage_provider",
        return_value=_storage(),
    ):
        resp = await _put(admin_client, application.id, b"not a pdf", "application/pdf")  # pyright: ignore[reportArgumentType]
    assert resp.status_code == 400
    assert resp.json()["detail"] == "invalid_resume"


@pytest.mark.asyncio
async def test_too_large_is_413(admin_client: AsyncClient, application: Application):
    big = _PDF + b"\x00" * (10 * 1024 * 1024)
    resp = await _put(admin_client, application.id, big, "application/pdf")  # pyright: ignore[reportArgumentType]
    assert resp.status_code == 413


@pytest.mark.asyncio
async def test_unknown_application_is_404(admin_client: AsyncClient):
    with patch(
        "rs_api.api.admin.application_resume.get_storage_provider",
        return_value=_storage(),
    ):
        resp = await _put(admin_client, 999_999, _PDF, "application/pdf")
    assert resp.status_code == 404


@pytest.mark.asyncio
async def test_requires_admin(public_client: AsyncClient, application: Application):
    resp = await _put(public_client, application.id, _PDF, "application/pdf")  # pyright: ignore[reportArgumentType]
    assert resp.status_code == 401


@pytest.mark.asyncio
async def test_a_non_admin_is_403(
    company_role_client: AsyncClient, application: Application
):
    storage = _storage()
    with patch(
        "rs_api.api.admin.application_resume.get_storage_provider",
        return_value=storage,
    ):
        resp = await _put(company_role_client, application.id, _PDF, "application/pdf")  # pyright: ignore[reportArgumentType]
    assert resp.status_code == 403
    storage.upload_file.assert_not_called()


@pytest.mark.asyncio
async def test_a_doc_declared_as_pdf_is_422(
    admin_client: AsyncClient, application: Application
):
    """The CV rules of every route: the extension decides, not the header."""
    storage = _storage()
    ole = b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1" + b"\x00" * 100
    with patch(
        "rs_api.api.admin.application_resume.get_storage_provider",
        return_value=storage,
    ):
        resp = await _put(
            admin_client, application.id, ole, "application/pdf", "cv.doc"
        )  # pyright: ignore[reportArgumentType]
    assert resp.status_code == 422
    assert resp.json()["detail"] == "unsupported_file_type"
    storage.upload_file.assert_not_called()
