"""Email service abstraction layer for email providers."""

import logging
from abc import ABC, abstractmethod
from collections.abc import Mapping
from dataclasses import dataclass
from typing import List, Optional

import aiosmtplib
from botocore.exceptions import ClientError

from rs_shared.core.infrastructure.aws import get_aws_session
from rs_shared.core.infrastructure.config import settings
from rs_shared.core.services.email_mime import Attachment, build_mime_message

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class SendResult:
    """Outcome of one send.

    ``message_id`` is the id the provider gave the accepted message (SES
    ``MessageId``). The worker stores it on the outbox row so a delivery
    question ("did they get it?") can be traced in the provider's logs.

    None when the transport gives no id, which today includes prod: it sends
    through Resend over SMTP, and Resend's docs don't say its SMTP reply
    carries the email id, so none is parsed out of it. Prod rows keep an
    empty id until a Resend HTTP-API provider (which returns one) exists.
    """

    sent: bool
    message_id: str | None = None


class EmailProvider(ABC):
    """Abstract base class for email providers."""

    @abstractmethod
    async def send_email(
        self,
        to: str | List[str],
        subject: str,
        body: str,
        html_body: Optional[str] = None,
        attachments: Optional[List[Attachment]] = None,
        from_email: Optional[str] = None,
        headers: Optional[Mapping[str, str]] = None,
    ) -> SendResult:
        """Send one email.

        ``headers`` are extra message headers for this email only (e.g.
        ``List-Unsubscribe``); every provider puts them on the message it
        sends. The provider's ``reply_to`` goes on every email.
        """


class SESEmailProvider(EmailProvider):
    """AWS SES email provider implementation."""

    def __init__(
        self,
        region: str,
        from_email: str,
        access_key_id: Optional[str] = None,
        secret_access_key: Optional[str] = None,
        reply_to: Optional[str] = None,
    ):
        self.region = region
        self.from_email = from_email
        self.reply_to = reply_to
        self.access_key_id = access_key_id
        self.secret_access_key = secret_access_key
        self.session = get_aws_session()

    async def send_email(
        self,
        to: str | List[str],
        subject: str,
        body: str,
        html_body: Optional[str] = None,
        attachments: Optional[List[Attachment]] = None,
        from_email: Optional[str] = None,
        headers: Optional[Mapping[str, str]] = None,
    ) -> SendResult:
        recipients = [to] if isinstance(to, str) else to
        sender = from_email or self.from_email

        # The simple SendEmail call has no field for custom headers, so any
        # email that carries them goes out as a raw MIME message.
        if html_body or attachments or headers:
            return await self._send_raw(
                recipients,
                sender,
                subject,
                body,
                html_body,
                attachments or [],
                headers or {},
            )

        reply_to = {"ReplyToAddresses": [self.reply_to]} if self.reply_to else {}

        async with self.session.client(  # type: ignore[attr-defined]  # aioboto3 session.client() is untyped; stubs incomplete
            "ses",
            region_name=self.region,
            aws_access_key_id=self.access_key_id,
            aws_secret_access_key=self.secret_access_key,
        ) as ses:
            try:
                response = await ses.send_email(
                    Source=sender,
                    Destination={"ToAddresses": recipients},
                    **reply_to,
                    Message={
                        "Subject": {"Data": subject, "Charset": "UTF-8"},
                        "Body": {"Text": {"Data": body, "Charset": "UTF-8"}},
                    },
                )
                return SendResult(sent=True, message_id=response.get("MessageId"))
            except ClientError as e:
                logger.error(f"SES error sending email: {e}")
                return SendResult(sent=False)

    async def _send_raw(
        self,
        recipients: List[str],
        sender: str,
        subject: str,
        body: str,
        html_body: Optional[str],
        attachments: List[Attachment],
        headers: Mapping[str, str],
    ) -> SendResult:
        msg = build_mime_message(
            sender,
            recipients,
            subject,
            body,
            html_body,
            attachments,
            reply_to=self.reply_to,
            headers=headers,
        )
        async with self.session.client(  # type: ignore[attr-defined]  # aioboto3 session.client() is untyped; stubs incomplete
            "ses",
            region_name=self.region,
            aws_access_key_id=self.access_key_id,
            aws_secret_access_key=self.secret_access_key,
        ) as ses:
            try:
                response = await ses.send_raw_email(
                    Source=sender,
                    Destinations=recipients,
                    RawMessage={"Data": msg.as_bytes()},
                )
                return SendResult(sent=True, message_id=response.get("MessageId"))
            except ClientError as e:
                logger.error(f"SES raw email error: {e}")
                return SendResult(sent=False)


class SMTPEmailProvider(EmailProvider):
    """SMTP email provider."""

    def __init__(
        self,
        smtp_host: str,
        smtp_port: int,
        smtp_user: Optional[str] = None,
        smtp_password: Optional[str] = None,
        from_email: Optional[str] = None,
        use_tls: bool = True,
        reply_to: Optional[str] = None,
    ):
        self.smtp_host = smtp_host
        self.smtp_port = smtp_port
        self.smtp_user = smtp_user
        self.smtp_password = smtp_password
        self.from_email = from_email or smtp_user
        self.use_tls = use_tls
        self.reply_to = reply_to

    async def send_email(
        self,
        to: str | List[str],
        subject: str,
        body: str,
        html_body: Optional[str] = None,
        attachments: Optional[List[Attachment]] = None,
        from_email: Optional[str] = None,
        headers: Optional[Mapping[str, str]] = None,
    ) -> SendResult:
        recipients = [to] if isinstance(to, str) else to
        sender = from_email or self.from_email

        if not sender:
            raise ValueError("No sender email address configured")

        msg = build_mime_message(
            sender,
            recipients,
            subject,
            body,
            html_body,
            attachments or [],
            reply_to=self.reply_to,
            headers=headers or {},
        )
        try:
            await aiosmtplib.send(
                msg,
                hostname=self.smtp_host,
                port=self.smtp_port,
                username=self.smtp_user or None,
                password=self.smtp_password or None,
                start_tls=self.use_tls,
                timeout=30,
            )
            return SendResult(sent=True)
        except Exception as e:
            logger.error(f"SMTP error sending email: {e}")
            return SendResult(sent=False)


def get_email_provider() -> EmailProvider:
    """Factory function to get email provider based on configuration.

    Every email gets ``Reply-To: settings.support_email`` (#1204): mail is sent
    from noreply@, an archive-only group nobody reads, so a reply to an app
    email would otherwise reach no one. It is the same address as the footer's
    support link.
    """
    if settings.email_provider == "ses":
        if not settings.aws_ses_from_email:
            raise ValueError("AWS_SES_FROM_EMAIL must be set when using SES")
        return SESEmailProvider(
            region=settings.aws_region,
            from_email=settings.aws_ses_from_email,
            access_key_id=settings.aws_access_key_id,
            secret_access_key=settings.aws_secret_access_key,
            reply_to=settings.support_email,
        )
    else:  # smtp
        return SMTPEmailProvider(
            smtp_host=settings.smtp_host,
            smtp_port=settings.smtp_port,
            smtp_user=settings.smtp_user,
            smtp_password=settings.smtp_password,
            from_email=settings.smtp_from_email,
            use_tls=settings.smtp_use_tls,
            reply_to=settings.support_email,
        )
