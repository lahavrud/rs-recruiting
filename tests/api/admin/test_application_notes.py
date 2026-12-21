"""Integration tests for the admin per-application notes endpoints."""

import pytest
from httpx import AsyncClient

from rs_shared.models import Application, User
from rs_shared.schemas import NOTE_MAX_LENGTH
from tests.conftest import audit_rows


def _url(application_id: int, note_id: int | None = None) -> str:
    base = f"/api/admin/applications/{application_id}/notes"
    return base if note_id is None else f"{base}/{note_id}"


@pytest.mark.asyncio
async def test_notes_endpoints_require_admin(
    public_client: AsyncClient, application: Application
):
    assert (await public_client.get(_url(application.id))).status_code == 401
    assert (
        await public_client.post(_url(application.id), json={"body": "x"})
    ).status_code == 401
    assert (
        await public_client.patch(_url(application.id, 1), json={"body": "x"})
    ).status_code == 401
    assert (await public_client.delete(_url(application.id, 1))).status_code == 401


@pytest.mark.asyncio
async def test_notes_endpoints_reject_a_company_user(
    company_role_client: AsyncClient, application: Application
):
    assert (await company_role_client.get(_url(application.id))).status_code == 403
    response = await company_role_client.post(_url(application.id), json={"body": "x"})
    assert response.status_code == 403


@pytest.mark.asyncio
async def test_create_list_edit_delete_round_trip(
    admin_client: AsyncClient, application: Application, admin_user: User
):
    created = await admin_client.post(_url(application.id), json={"body": "  hello "})
    assert created.status_code == 201
    note = created.json()
    assert note["body"] == "hello"
    assert note["author_email"] == admin_user.email
    assert note["author_user_id"] == admin_user.id
    assert note["is_legacy"] is False and note["edited_at"] is None

    listed = await admin_client.get(_url(application.id))
    assert listed.status_code == 200
    assert [n["id"] for n in listed.json()] == [note["id"]]

    patched = await admin_client.patch(
        _url(application.id, note["id"]), json={"body": "changed"}
    )
    assert patched.status_code == 200
    assert patched.json()["body"] == "changed"
    assert patched.json()["edited_at"] is not None

    deleted = await admin_client.delete(_url(application.id, note["id"]))
    assert deleted.status_code == 204
    assert (await admin_client.get(_url(application.id))).json() == []
    assert len(await audit_rows("application.note_delete")) == 1


@pytest.mark.asyncio
async def test_unknown_application_is_404(admin_client: AsyncClient):
    for response in (
        await admin_client.get(_url(99999)),
        await admin_client.post(_url(99999), json={"body": "x"}),
    ):
        assert response.status_code == 404
        assert response.json()["detail"] == "application_not_found"


@pytest.mark.asyncio
async def test_note_of_another_application_is_404(
    admin_client: AsyncClient, application: Application
):
    note_id = (
        await admin_client.post(_url(application.id), json={"body": "x"})
    ).json()["id"]
    wrong_app = application.id + 1000

    patched = await admin_client.patch(_url(wrong_app, note_id), json={"body": "y"})
    deleted = await admin_client.delete(_url(wrong_app, note_id))
    missing = await admin_client.delete(_url(application.id, 99999))
    for response in (patched, deleted, missing):
        assert response.status_code == 404
        assert response.json()["detail"] == "application_note_not_found"


@pytest.mark.asyncio
@pytest.mark.parametrize("body", ["", "   \n\t ", "x" * (NOTE_MAX_LENGTH + 1), None])
async def test_invalid_body_is_422(
    admin_client: AsyncClient, application: Application, body
):
    response = await admin_client.post(_url(application.id), json={"body": body})
    assert response.status_code == 422
    note_id = (
        await admin_client.post(_url(application.id), json={"body": "ok"})
    ).json()["id"]
    patched = await admin_client.patch(
        _url(application.id, note_id), json={"body": body}
    )
    assert patched.status_code == 422


@pytest.mark.asyncio
async def test_body_at_the_cap_is_accepted(
    admin_client: AsyncClient, application: Application
):
    response = await admin_client.post(
        _url(application.id), json={"body": "x" * NOTE_MAX_LENGTH}
    )
    assert response.status_code == 201
