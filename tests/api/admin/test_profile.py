"""API tests for /api/admin/me/profile (the admin's own name and phone)."""

from httpx import AsyncClient

from rs_shared.models import User

URL = "/api/admin/me/profile"


async def test_profile_requires_a_login(public_client: AsyncClient):
    assert (await public_client.get(URL)).status_code == 401
    assert (await public_client.patch(URL, json={})).status_code == 401


async def test_profile_refuses_a_company_user(company_role_client: AsyncClient):
    assert (await company_role_client.get(URL)).status_code == 403
    assert (
        await company_role_client.patch(URL, json={"full_name": "x y"})
    ).status_code == 403


async def test_read_save_and_read_back(admin_client: AsyncClient, admin_user: User):
    empty = await admin_client.get(URL)
    assert empty.status_code == 200
    assert empty.json() == {"email": admin_user.email, "full_name": None, "phone": None}

    saved = await admin_client.patch(
        URL, json={"full_name": " דנה לוי ", "phone": "050-123-4567"}
    )
    assert saved.status_code == 200
    assert saved.json() == {
        "email": admin_user.email,
        "full_name": "דנה לוי",
        "phone": "050-123-4567",
    }

    # A field left out keeps its value.
    partial = await admin_client.patch(URL, json={"phone": None})
    assert partial.json()["full_name"] == "דנה לוי"
    assert partial.json()["phone"] is None
    assert (await admin_client.get(URL)).json() == partial.json()


async def test_an_invalid_phone_is_422(admin_client: AsyncClient):
    response = await admin_client.patch(URL, json={"phone": "03-1234567"})
    assert response.status_code == 422


async def test_the_email_and_account_cannot_be_changed_here(
    admin_client: AsyncClient, admin_user: User
):
    for extra in ({"email": "other@test.com"}, {"user_id": 999, "full_name": "דנה"}):
        response = await admin_client.patch(URL, json=extra)
        assert response.status_code == 422
    profile = (await admin_client.get(URL)).json()
    assert profile == {"email": admin_user.email, "full_name": None, "phone": None}
