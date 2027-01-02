"""Status-email opt-out (#1287): the unsubscribe token, its links, and the send filter.

A candidate can stop the status-update emails (``EmailType.opt_out ==
STATUS_UPDATES``: the decline and the job-closed email). The flag is
``CandidateProfile.status_emails_off_at``. Every candidate has a profile,
anonymous applicants (``user_id`` NULL) included, and a repeat guest
application with the same address reuses it, so the link identifies the
profile and needs no login.

Token: ``<profile id>.<MAC>``, the MAC an HMAC-SHA256 of the profile id under
a key derived from ``JWT_SECRET_KEY`` with a purpose label (``_KEY_LABEL``),
truncated to 128 bits. The JWT secret itself never signs anything here, so
this key can't collide with a JWT signature or another use of the secret (the
login throttle HMACs e-mail addresses with the raw secret; the label has no
"@", so it is never one of those hashes). No expiry and no DB row:
an unsubscribe link must keep working for as long as the email exists.
Rotating ``JWT_SECRET_KEY`` invalidates the links in emails already sent;
the page then tells the candidate to use the profile toggle or write to
support.

The filter (``split_opted_out``) runs where suppression does: when the row is
inserted and again when it is claimed for sending, so an email queued (or,
later, held for a delayed send) before the candidate opted out is not sent.
Matching is by address, like suppression: the status emails go to
``CandidateProfile.email``, which is unique.
"""

import base64
import hashlib
import hmac
from urllib.parse import quote

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from rs_shared.core.infrastructure.config import get_jwt_secret_key, settings
from rs_shared.core.services.email_suppression import normalize_email
from rs_shared.models import CandidateProfile
from rs_shared.templates.email_blocks import STATUS_UPDATES
from rs_shared.templates.email_types import EMAIL_TYPES

STATUS_UPDATE_TYPES = frozenset(
    type_id for type_id, t in EMAIL_TYPES.items() if t.opt_out == STATUS_UPDATES
)

_KEY_LABEL = b"status-email-unsubscribe-v1"
_MAC_BYTES = 16
# A profile id is a Postgres integer; anything longer is not a token of ours.
_MAX_ID_DIGITS = 10


def _mac(profile_id: int) -> str:
    key = hmac.new(
        get_jwt_secret_key().encode("utf-8"), _KEY_LABEL, hashlib.sha256
    ).digest()
    digest = hmac.new(
        key, f"status-emails:{profile_id}".encode("ascii"), hashlib.sha256
    ).digest()
    return base64.urlsafe_b64encode(digest[:_MAC_BYTES]).rstrip(b"=").decode("ascii")


def unsubscribe_token(profile_id: int) -> str:
    """The token in a candidate's unsubscribe link."""
    return f"{profile_id}.{_mac(profile_id)}"


def profile_id_from_token(token: str) -> int | None:
    """The profile id a token was made for, or None if it is not genuine."""
    raw_id, sep, mac = token.partition(".")
    if not sep or not (raw_id.isascii() and raw_id.isdigit()):
        return None
    if len(raw_id) > _MAX_ID_DIGITS or not mac.isascii():
        return None
    profile_id = int(raw_id)
    if not hmac.compare_digest(mac.encode("ascii"), _mac(profile_id).encode("ascii")):
        return None
    return profile_id


def _base_url() -> str:
    return settings.frontend_base_url.rstrip("/")


def unsubscribe_page_url(profile_id: int) -> str:
    """The footer link: the site's confirm page (a GET never unsubscribes)."""
    return f"{_base_url()}/unsubscribe?token={quote(unsubscribe_token(profile_id))}"


def unsubscribe_headers(profile_id: int) -> dict[str, str]:
    """RFC 8058 one-click headers: HTTPS only, no ``mailto:`` (decision 7).

    The URI is the API endpoint, which a mail client POSTs to with no cookies
    or auth; a GET of it (a client without one-click) redirects to the page.
    """
    token = quote(unsubscribe_token(profile_id))
    return {
        "List-Unsubscribe": f"<{_base_url()}/api/email/unsubscribe?token={token}>",
        "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    }


async def split_opted_out(
    session: AsyncSession, email_type: str | None, addresses: list[str]
) -> tuple[list[str], list[str]]:
    """Split ``addresses`` into (still sendable, opted out) for this email type.

    Only the status-update types are filtered; every other email is essential
    and goes to everyone.
    """
    if email_type not in STATUS_UPDATE_TYPES or not addresses:
        return addresses, []
    wanted = {normalize_email(a) for a in addresses}
    # lower() on the column too: profiles store the address lower-cased since
    # registration normalised it, but older rows may not be.
    rows = await session.execute(
        select(func.lower(CandidateProfile.email)).where(
            func.lower(CandidateProfile.email).in_(wanted),
            CandidateProfile.status_emails_off_at.is_not(None),  # type: ignore[union-attr]  # SQLAlchemy column; stubs incomplete
        )
    )
    off = set(rows.scalars().all())
    return (
        [a for a in addresses if normalize_email(a) not in off],
        [a for a in addresses if normalize_email(a) in off],
    )
