"""The MIME message every provider sends: text, HTML, attachments, headers.

Split out of ``email.py`` (the providers) so the headers an email carries are
built and tested in one place, whichever provider sends it.
"""

import re
from collections.abc import Mapping
from email.mime.application import MIMEApplication
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from typing import List, Optional

# (filename, raw_bytes, mimetype)
Attachment = tuple[str, bytes, str]

# The only headers a single email may add on top of the builder's own. An
# allowlist, not a denylist of the builder's headers: aiosmtplib derives the
# SMTP envelope from more than From and To (Sender becomes MAIL FROM, Resent-*
# replace the recipients), and Message-ID, Date, MIME-Version or
# Content-Transfer-Encoding would contradict the outer multipart's own. These
# two are what the status-email opt-out needs (RFC 8058, #1287). A new one
# goes here with the reason it can't touch the envelope or the MIME structure.
ALLOWED_HEADERS = frozenset({"list-unsubscribe", "list-unsubscribe-post"})

# RFC 5322 field-name: printable US-ASCII except ":", no spaces.
_FIELD_NAME = re.compile(r"[\x21-\x39\x3b-\x7e]+")
# A value: printable US-ASCII, space and tab. The allowed headers are RFC 8058
# ASCII URIs. Anything else got past a CR/LF-only check and then misbehaved
# (review of #1341, N5): \x0b, \x0c, \x1c are line breaks to str.splitlines,
# so the queued row failed at send with an email.errors header error; \x00
# reached the header raw (or failed the JSONB insert); \x85, U+2028 and NBSP
# were silently RFC 2047-encoded.
_FIELD_VALUE = re.compile(r"[\x20-\x7e\t]*")


def validate_headers(headers: Optional[Mapping[str, str]]) -> None:
    """Refuse a per-email header the message must not carry: ``ValueError``.

    Run when the email is queued (``email_outbox.insert_email``), so a bad
    header fails the caller's transaction, and again when the message is built
    for sending, as the backstop for rows queued before this check.
    """
    for name, value in (headers or {}).items():
        if not _FIELD_NAME.fullmatch(name):
            raise ValueError(f"{name!r} is not a valid header name")
        if name.lower() not in ALLOWED_HEADERS:
            raise ValueError(f"{name!r} is not an allowed per-email header")
        if "\r" in value or "\n" in value:
            raise ValueError(f"header {name!r} has a line break")
        if not _FIELD_VALUE.fullmatch(value):
            raise ValueError(f"header {name!r} has a character outside printable ASCII")


def build_mime_message(
    sender: str,
    recipients: List[str],
    subject: str,
    body: str,
    html_body: Optional[str],
    attachments: List[Attachment],
    *,
    reply_to: Optional[str] = None,
    headers: Optional[Mapping[str, str]] = None,
) -> MIMEMultipart:
    """Build a MIME message supporting plain text, HTML, and attachments.

    ``headers`` are added after the standard ones. A name outside
    ``ALLOWED_HEADERS``, an invalid name, or a value with a line break (header
    injection) or any other character outside printable ASCII raises
    ``ValueError``: the send fails loudly instead of going out wrong.
    """
    validate_headers(headers)
    outer = MIMEMultipart("mixed")
    outer["From"] = sender
    outer["To"] = ", ".join(recipients)
    outer["Subject"] = subject
    if reply_to:
        outer["Reply-To"] = reply_to
    for name, value in (headers or {}).items():
        outer[name] = value

    alt = MIMEMultipart("alternative")
    alt.attach(MIMEText(body, "plain", "utf-8"))
    if html_body:
        alt.attach(MIMEText(html_body, "html", "utf-8"))
    outer.attach(alt)

    for filename, data, mimetype in attachments:
        part = MIMEApplication(data, Name=filename)
        part["Content-Disposition"] = f'attachment; filename="{filename}"'
        part["Content-Type"] = f'{mimetype}; name="{filename}"'
        outer.attach(part)

    return outer
