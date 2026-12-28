"""Shared query predicates for the admin list endpoints."""

import re

from sqlalchemy import ColumnElement, and_, exists, func, or_

from rs_shared.enums import UserRole
from rs_shared.models import ActivationToken, CandidateProfile, User

# A phone search needs this many digits; fewer would match most numbers.
PHONE_SEARCH_MIN_DIGITS = 4
# Only digits and what people type between them: "050-123 4567", "+972 (50) 123".
# ASCII only, as Postgres's \D is: "٠٥٠" would otherwise strip to nothing there.
_PHONE_SHAPED = re.compile(r"[\d\s+\-().]+", re.ASCII)
_NON_DIGIT = re.compile(r"\D", re.ASCII)
# An Israeli international prefix (+972 or 00972) stands for the leading 0.
_IL_PREFIX = "^(00)?972"
# A full international number has at least this many digits (972 50 123 4567
# has 12); a shorter bare 972... is more likely the middle of a local number.
_INTL_MIN_DIGITS = 10
# Invisible direction marks that WhatsApp Web and contacts apps wrap around a
# copied number: LRM/RLM, the embeddings and overrides, and the isolates, plus
# the BOM (U+FEFF), which JS's trim() removes but Python's strip() keeps.
# They aren't whitespace to Python, so strip() keeps them and the query isn't
# digits.
_BIDI_MARKS = re.compile("[\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]")


def candidate_not_deleted() -> ColumnElement[bool]:
    """Match candidate profiles that have not been tombstoned.

    Both the candidates list and the applications list hide tombstoned
    candidates by default, and the admin overview's inbox counts must agree
    with those lists. Kept here so the
    definition of "deleted" (and its pyright suppression) lives in one place.
    """
    return CandidateProfile.deleted_at.is_(None)  # pyright: ignore[reportArgumentType]


def company_approved_not_activated() -> ColumnElement[bool]:
    """Match a user who holds a live activation link: unused and unexpired.

    Registration mints no token; only the admin's approval does, and
    activation marks it used. So a live token on an inactive company means
    "approved, waiting for the owner to activate". An expired one does not:
    only the admin can send a working link again (re-approving replaces it),
    so that company is back with the admin, and stays there when the nightly
    purge later deletes the dead token (``purge_expired_activation_tokens``).
    """
    return exists().where(
        ActivationToken.user_id == User.id,  # pyright: ignore[reportArgumentType]
        ActivationToken.used == False,  # noqa: E712
        ActivationToken.expires_at > func.now(),  # pyright: ignore[reportArgumentType]
    )


def company_awaiting_approval() -> ColumnElement[bool]:
    """Match a registered company the admin has not approved yet.

    The one definition behind the nav badge, the home status line and the
    companies page's pending-tab count (the count endpoint and the overview's
    inbox). The pending list also shows approved companies whose owner hasn't
    activated, after these: they wait on the company, not on the admin. Join
    ``User`` (and ``CompanyProfile``, for a profile) in the caller.
    """
    return and_(
        User.role == UserRole.COMPANY,  # pyright: ignore[reportArgumentType]
        User.is_active == False,  # noqa: E712
        ~company_approved_not_activated(),
    )


def _phone_digit_terms(q: str) -> list[str]:
    """Digit strings to look for in a phone, or none if ``q`` isn't a phone.

    The raw digits, plus the local form with a leading 0 when ``q`` is an
    international number: written with ``+`` or ``00``, or 10+ digits. So
    "+972 50-123" finds "050-1234567", while a bare "972-1234" stays a
    raw-digits search. The minimum counts the local form: "+972 5" is "05",
    which would match most numbers. Direction marks from a pasted number are
    ignored.
    """
    # Marks first, then the trim, as the frontend does: a mark outside a
    # space would otherwise keep the space.
    q = _BIDI_MARKS.sub("", q).strip()
    if not _PHONE_SHAPED.fullmatch(q):
        return []
    raw = _NON_DIGIT.sub("", q)
    international = (
        q.startswith("+") or raw.startswith("00") or len(raw) >= _INTL_MIN_DIGITS
    )
    local = re.sub(_IL_PREFIX, "0", raw) if international else raw
    if len(local) < PHONE_SEARCH_MIN_DIGITS:
        return []
    return list(dict.fromkeys((raw, local)))


LIKE_ESCAPE = "\\"


def contains_pattern(q: str) -> str:
    """A LIKE pattern for ``q`` as a plain substring: ``%`` and ``_`` are literal.

    Use with ``escape=LIKE_ESCAPE``. Without it "%%" or "__" (two characters,
    past the minimum) would match every row.
    """
    escaped = (
        q.replace(LIKE_ESCAPE, LIKE_ESCAPE * 2)
        .replace("%", LIKE_ESCAPE + "%")
        .replace("_", LIKE_ESCAPE + "_")
    )
    return f"%{escaped}%"


def candidate_matches_search(q: str) -> ColumnElement[bool]:
    """Match a candidate whose name, email or phone fits the admin's search.

    Name and email: case-insensitive substring. Phone: digits only on both
    sides, with +972 equal to a leading 0, and only for a phone-shaped query
    of at least ``PHONE_SEARCH_MIN_DIGITS`` digits (so "dan2024" or "05"
    match no phone). Done in SQL per row: at hundreds of candidates no index
    is needed.
    """
    term = contains_pattern(q)
    conditions: list[ColumnElement[bool]] = [
        CandidateProfile.full_name.ilike(term, escape=LIKE_ESCAPE),  # pyright: ignore[reportArgumentType]
        CandidateProfile.email.ilike(term, escape=LIKE_ESCAPE),  # pyright: ignore[reportArgumentType]
    ]
    digits_terms = _phone_digit_terms(q)
    if digits_terms:
        digits = func.regexp_replace(CandidateProfile.phone, r"\D", "", "g")
        local = func.regexp_replace(digits, _IL_PREFIX, "0")
        for d in digits_terms:
            conditions.append(digits.like(f"%{d}%"))
            conditions.append(local.like(f"%{d}%"))
    return or_(*conditions)
