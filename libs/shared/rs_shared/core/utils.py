"""Shared utility helpers used across core and service layers."""

from datetime import datetime, timezone


def as_utc(ts: datetime) -> datetime:
    """``ts`` as an aware datetime, reading a naive one as UTC.

    The models declare ``DateTime(timezone=True)``, but a column the database
    holds as ``timestamp without time zone`` comes back naive, and comparing it
    with an aware value raises ``TypeError`` (the admin counts 500 of
    2026-12-26). Everything we write is UTC, so naive means UTC. A naive value
    would also serialize without an offset, which a browser reads as local time.

    Migration ``48a1f1562519`` converts prod's naive columns; once prod is on
    it (check ``information_schema``), this can go in the release after.
    """
    return ts.replace(tzinfo=timezone.utc) if ts.tzinfo is None else ts


def mask_email(email: str | list[str]) -> str:
    """Mask an email address (or list of addresses) for safe logging.

    Returns ``ab***@domain.com`` for a single address, or a comma-separated
    masked list when given multiple addresses.
    """
    if isinstance(email, list):
        return ", ".join(mask_email(e) for e in email)
    parts = email.split("@", 1)
    if len(parts) != 2:
        return "***"
    local, domain = parts
    return f"{local[:2]}***@{domain}"
