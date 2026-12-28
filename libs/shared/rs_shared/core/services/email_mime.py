"""The MIME message every provider sends: text, HTML, attachments, headers.

Split out of ``email.py`` (the providers) so the headers an email carries are
built and tested in one place, whichever provider sends it.
"""

from collections.abc import Mapping
from email.mime.application import MIMEApplication
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from typing import List, Optional

# (filename, raw_bytes, mimetype)
Attachment = tuple[str, bytes, str]

# Headers the message builder sets itself. A per-email header may not replace
# them: From and To are the envelope's, and Reply-To is the provider's one
# monitored reply address (settings.support_email).
_RESERVED_HEADERS = frozenset(
    {"from", "to", "cc", "bcc", "subject", "reply-to", "content-type"}
)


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

    ``headers`` are added after the standard ones. A name the builder sets
    itself, or a value with a line break (header injection), raises
    ``ValueError``: the send fails loudly instead of going out wrong.
    """
    outer = MIMEMultipart("mixed")
    outer["From"] = sender
    outer["To"] = ", ".join(recipients)
    outer["Subject"] = subject
    if reply_to:
        outer["Reply-To"] = reply_to
    for name, value in (headers or {}).items():
        if name.lower() in _RESERVED_HEADERS:
            raise ValueError(f"header {name!r} is set by the message builder")
        if "\r" in value or "\n" in value:
            raise ValueError(f"header {name!r} has a line break")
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
