"""API tests for the unsubscribe link in the status emails (#1287)."""

from urllib.parse import parse_qs, urlsplit

from rs_shared.core.services.email_optout import unsubscribe_token
from rs_shared.models import CandidateProfile

URL = "/api/email/unsubscribe"


async def _profile(session_local_factory) -> CandidateProfile:
    async with session_local_factory() as session:
        profile = CandidateProfile(full_name="Dana", email="dana@test.com")
        session.add(profile)
        await session.commit()
        await session.refresh(profile)
        return profile


async def _off_at(session_local_factory, profile_id: int):
    async with session_local_factory() as session:
        profile = await session.get(CandidateProfile, profile_id)
        assert profile is not None
        return profile.status_emails_off_at


async def test_get_only_redirects_to_the_confirm_page(
    public_client, test_db, session_local_factory
):
    """Link scanners fetch every URL in an email: a GET must change nothing."""
    profile = await _profile(session_local_factory)
    token = unsubscribe_token(profile.id)  # pyright: ignore[reportArgumentType]

    resp = await public_client.get(URL, params={"token": token})

    assert resp.status_code == 303
    location = urlsplit(resp.headers["location"])
    assert location.path == "/unsubscribe"
    assert parse_qs(location.query) == {"token": [token]}
    assert await _off_at(session_local_factory, profile.id) is None  # pyright: ignore[reportArgumentType]


async def test_one_click_post_unsubscribes(
    public_client, test_db, session_local_factory
):
    """RFC 8058: the mail client POSTs the form body to the header's URI."""
    profile = await _profile(session_local_factory)
    token = unsubscribe_token(profile.id)  # pyright: ignore[reportArgumentType]

    resp = await public_client.post(
        URL,
        params={"token": token},
        content="List-Unsubscribe=One-Click",
        headers={"Content-Type": "application/x-www-form-urlencoded"},
    )

    assert resp.status_code == 200
    assert resp.json() == {"unsubscribed": True}
    assert await _off_at(session_local_factory, profile.id) is not None  # pyright: ignore[reportArgumentType]


async def test_post_is_idempotent(public_client, test_db, session_local_factory):
    profile = await _profile(session_local_factory)
    token = unsubscribe_token(profile.id)  # pyright: ignore[reportArgumentType]

    first = await public_client.post(URL, params={"token": token})
    off_at = await _off_at(session_local_factory, profile.id)  # pyright: ignore[reportArgumentType]
    second = await public_client.post(URL, params={"token": token})

    assert (first.status_code, second.status_code) == (200, 200)
    assert await _off_at(session_local_factory, profile.id) == off_at  # pyright: ignore[reportArgumentType]


async def test_a_forged_or_missing_token_is_400(
    public_client, test_db, session_local_factory
):
    profile = await _profile(session_local_factory)

    forged = await public_client.post(URL, params={"token": f"{profile.id}.nope"})
    missing = await public_client.post(URL)

    assert forged.status_code == missing.status_code == 400
    assert forged.json()["detail"] == "invalid_unsubscribe_token"
    assert await _off_at(session_local_factory, profile.id) is None  # pyright: ignore[reportArgumentType]


async def test_post_never_redirects(public_client, test_db):
    """One-click clients don't follow redirects; a genuine token for a profile
    that is gone answers 200 like any other."""
    resp = await public_client.post(URL, params={"token": unsubscribe_token(999_999)})

    assert resp.status_code == 200
