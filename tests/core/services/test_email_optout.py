"""Tests for the status-email opt-out token, links and send filter (#1287)."""

import base64
import hashlib
import hmac
from datetime import datetime, timezone
from urllib.parse import parse_qs, urlsplit

import pytest

from rs_shared.core.infrastructure.config import settings
from rs_shared.core.services.email_optout import (
    STATUS_UPDATE_TYPES,
    profile_id_from_token,
    split_opted_out,
    unsubscribe_headers,
    unsubscribe_page_url,
    unsubscribe_token,
)
from rs_shared.models import CandidateProfile

# ---------------------------------------------------------------------------
# Token
# ---------------------------------------------------------------------------


def test_token_round_trips_to_its_profile():
    assert profile_id_from_token(unsubscribe_token(42)) == 42


def test_token_is_stable_and_per_profile():
    """No expiry and no randomness: the link in an old email keeps working."""
    assert unsubscribe_token(42) == unsubscribe_token(42)
    assert unsubscribe_token(42) != unsubscribe_token(43)


def test_token_carries_a_128_bit_mac():
    _, mac = unsubscribe_token(7).split(".")
    assert len(mac) == 22  # 16 bytes, unpadded base64url
    assert set(mac) <= set(
        "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"
    )


def test_a_mac_for_one_profile_does_not_open_another():
    _, mac = unsubscribe_token(42).split(".")
    assert profile_id_from_token(f"43.{mac}") is None


@pytest.mark.parametrize(
    "token",
    [
        "",
        "42",
        "42.",
        ".abc",
        "abc.def",
        "-1.abc",
        "42.not-the-mac",
        "12345678901.abc",  # longer than any integer id
        "٤٢.abc",  # Arabic-Indic digits pass str.isdigit()
        "42.מק",  # non-ASCII MAC must not raise in compare_digest
    ],
)
def test_malformed_or_forged_tokens_are_refused(token):
    assert profile_id_from_token(token) is None


def test_rotating_the_jwt_secret_invalidates_old_tokens(monkeypatch):
    token = unsubscribe_token(42)
    monkeypatch.setattr(settings, "jwt_secret_key", "x" * 40)
    assert profile_id_from_token(token) is None


def test_the_key_is_not_the_jwt_secret_itself():
    """A purpose-derived key: the MAC is not an HMAC under the raw secret."""
    raw = hmac.new(
        settings.jwt_secret_key.encode(),  # type: ignore[union-attr]  # set by conftest
        b"status-emails:42",
        hashlib.sha256,
    ).digest()[:16]
    naive = base64.urlsafe_b64encode(raw).rstrip(b"=").decode()
    assert unsubscribe_token(42) != f"42.{naive}"


# ---------------------------------------------------------------------------
# Links and headers
# ---------------------------------------------------------------------------


@pytest.fixture
def base_url(monkeypatch):
    monkeypatch.setattr(settings, "frontend_base_url", "https://rs.test/")


def test_page_url_is_the_sites_confirm_page(base_url):
    url = urlsplit(unsubscribe_page_url(42))
    assert (url.scheme, url.netloc, url.path) == ("https", "rs.test", "/unsubscribe")
    assert parse_qs(url.query) == {"token": [unsubscribe_token(42)]}


def test_headers_are_rfc_8058_one_click_https_only(base_url):
    headers = unsubscribe_headers(42)
    assert headers == {
        "List-Unsubscribe": (
            f"<https://rs.test/api/email/unsubscribe?token={unsubscribe_token(42)}>"
        ),
        "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    }
    assert "mailto:" not in headers["List-Unsubscribe"]


def test_only_the_decline_and_job_closed_emails_can_be_stopped():
    assert STATUS_UPDATE_TYPES == {"application_rejection", "job_closed_candidate"}


# ---------------------------------------------------------------------------
# split_opted_out
# ---------------------------------------------------------------------------


async def _profile(session, email: str, *, off: bool) -> CandidateProfile:
    profile = CandidateProfile(
        full_name="Dana",
        email=email,
        status_emails_off_at=datetime.now(timezone.utc) if off else None,
    )
    session.add(profile)
    await session.flush()
    return profile


async def test_split_drops_only_opted_out_recipients(session):
    await _profile(session, "off@test.com", off=True)
    await _profile(session, "on@test.com", off=False)

    keep, dropped = await split_opted_out(
        session,
        "application_rejection",
        ["on@test.com", "Off@Test.com", "stranger@test.com"],
    )

    assert keep == ["on@test.com", "stranger@test.com"]
    assert dropped == ["Off@Test.com"]  # the form it was given


async def test_split_matches_a_display_name_address(session):
    await _profile(session, "off@test.com", off=True)

    keep, dropped = await split_opted_out(
        session, "job_closed_candidate", ["Dana <OFF@test.com>"]
    )

    assert (keep, dropped) == ([], ["Dana <OFF@test.com>"])


@pytest.mark.parametrize("email_type", [None, "application_received", "rejection"])
async def test_split_never_filters_an_essential_email(session, email_type):
    await _profile(session, "off@test.com", off=True)

    keep, dropped = await split_opted_out(session, email_type, ["off@test.com"])

    assert (keep, dropped) == (["off@test.com"], [])


async def test_split_with_no_addresses_runs_no_query(session, monkeypatch):
    async def _boom(*_a, **_k):
        raise AssertionError("queried")

    monkeypatch.setattr(session, "execute", _boom)
    assert await split_opted_out(session, "application_rejection", []) == ([], [])
