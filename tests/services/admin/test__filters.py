"""Unit tests for the shared admin list-query predicates."""

import json
from datetime import datetime, timezone
from pathlib import Path

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from rs_shared.models import CandidateProfile
from rs_shared.services.admin._filters import (
    _phone_digit_terms,
    candidate_matches_search,
    candidate_not_deleted,
)


@pytest.mark.asyncio
async def test_candidate_not_deleted_matches_only_live_profiles(session: AsyncSession):
    """The predicate keeps live profiles and drops tombstoned ones."""
    session.add(CandidateProfile(full_name="Live One", email="live@test.com"))
    session.add(
        CandidateProfile(
            full_name="[מחוק]",
            email="dead@deleted",
            deleted_at=datetime.now(timezone.utc),
        )
    )
    await session.commit()

    rows = (
        await session.execute(select(CandidateProfile).where(candidate_not_deleted()))
    ).scalars()
    emails = [row.email for row in rows]

    assert "live@test.com" in emails
    assert "dead@deleted" not in emails


# ---------------------------------------------------------------------------
# candidate_matches_search — the admin `q` over name, email and phone
# ---------------------------------------------------------------------------


@pytest.fixture
async def searchable(session: AsyncSession) -> None:
    session.add_all(
        [
            CandidateProfile(
                full_name="Dana Cohen", email="dana@test.com", phone="050-111-2233"
            ),
            CandidateProfile(
                full_name="Yossi Levi",
                email="yossi2024@test.com",
                phone="+972 54-999-8877",
            ),
            CandidateProfile(
                full_name="Middle Digits", email="mid@test.com", phone="0549721234"
            ),
            CandidateProfile(
                full_name="Has 01234", email="has01234@test.com", phone="050-1234567"
            ),
            CandidateProfile(full_name="No Phone", email="nophone@test.com"),
        ]
    )
    await session.commit()


async def _search(session: AsyncSession, q: str) -> list[str]:
    stmt = select(CandidateProfile.email).where(candidate_matches_search(q))
    return sorted((await session.execute(stmt)).scalars())


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("q", "expected"),
    [
        # Separators on either side don't matter.
        ("0501112233", ["dana@test.com"]),
        ("050-1112233", ["dana@test.com"]),
        ("050 111 2233", ["dana@test.com"]),
        ("(050) 111.22", ["dana@test.com"]),
        ("1112233", ["dana@test.com"]),
        # +972 / 972 / 00972 equal a leading 0, both ways.
        ("+972 50-111-2233", ["dana@test.com"]),
        ("972501112233", ["dana@test.com"]),
        ("00972501112233", ["dana@test.com"]),
        ("054-999-8877", ["yossi2024@test.com"]),
        ("0549998877", ["yossi2024@test.com"]),
        ("+972549998877", ["yossi2024@test.com"]),
        ("9998877", ["yossi2024@test.com"]),
        # A bare 972 short of a full number is just digits: no "01234" search.
        ("972-1234", ["mid@test.com"]),
        ("97254", ["yossi2024@test.com"]),
        # Digits are ASCII on both sides, as in Postgres.
        ("٠٥٠١١١٢٢٣٣", []),
        # Fewer than 4 digits: no phone match, so not everyone with 05x.
        ("050", []),
        ("05", []),
        ("+972 5", []),
        ("00972-50", []),
        # Pasted from WhatsApp Web or a contacts app, wrapped in direction marks.
        ("\u200e+972 50-111-2233\u200e", ["dana@test.com"]),
        ("\u202a054-999-8877\u202c", ["yossi2024@test.com"]),
    ],
)
async def test_candidate_matches_search_phone_digits(
    session: AsyncSession, searchable: None, q: str, expected: list[str]
):
    assert await _search(session, q) == expected


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("q", "expected"),
    [
        ("DANA", ["dana@test.com"]),
        ("levi", ["yossi2024@test.com"]),
        ("yossi2024@", ["yossi2024@test.com"]),
        ("nophone", ["nophone@test.com"]),
        (
            "@test.com",
            sorted(
                [
                    "dana@test.com",
                    "yossi2024@test.com",
                    "mid@test.com",
                    "has01234@test.com",
                    "nophone@test.com",
                ]
            ),
        ),
        # Digits inside a word are a name/email search, not a phone one.
        ("x1112233", []),
        ("zzz_no_match", []),
        # LIKE wildcards are literal: "%%" and "__" match nobody, not everybody.
        ("%%", []),
        ("__", []),
        ("\\", []),
    ],
)
async def test_candidate_matches_search_name_and_email_unchanged(
    session: AsyncSession, searchable: None, q: str, expected: list[str]
):
    assert await _search(session, q) == expected


# One case table with the frontend's hint (frontend/src/utils/phoneSearch.ts),
# so the two rules can't drift apart.
_PHONE_CASES = json.loads(
    (Path(__file__).parents[2] / "fixtures" / "phone_search_cases.json").read_text()
)["cases"]


@pytest.mark.parametrize("case", _PHONE_CASES, ids=lambda c: ascii(c["q"]))
def test_phone_digit_terms(case: dict):
    # Callers pass q.strip().
    assert _phone_digit_terms(case["q"].strip()) == case["terms"]
