"""RS's decline email to a candidate: what it says, and the one way it is sent.

``build_decline_email`` renders it, and both the admin's preview and the send
use it, so the preview is the email. ``queue_decline_email`` is the only path
that sends it: it puts it in the outbox in the caller's transaction and stamps
``Application.decline_emailed_at``, which is how a later decline of the same
application knows the candidate already has one.

Seams for the settings work: editable templates replace what
``build_decline_email`` renders, and the delayed (next working day 09:00) send
wraps ``queue_decline_email``.
"""

from datetime import datetime, timezone

from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from rs_shared.core.infrastructure.config import settings
from rs_shared.core.infrastructure.database_helpers import get_by_id_or_raise
from rs_shared.core.tasks import queue_email
from rs_shared.models import Application
from rs_shared.schemas import DeclineEmailPreview
from rs_shared.services.exceptions import ApplicationNotFoundError
from rs_shared.templates.email import build_application_rejection_html


def build_decline_email(
    *, to: str, candidate_name: str, job_title: str
) -> dict[str, str]:
    """The decline email as ``queue_email`` takes it: to, subject, body, html_body."""
    plain = (
        f"{candidate_name} שלום,\n\n"
        "ראשית, אנו רוצים להודות לך על הזמן שהשקעת בהגשת המועמדות ועל העניין "
        "שגילית בתפקיד.\n\n"
        "לאחר בחינה מעמיקה של קורות החיים מול צרכי הלקוח, הרינו לעדכנך כי בשלב "
        "זה הוחלט לבחון מועמדים שרקעם התעסוקתי תואם באופן מדויק יותר את הפרופיל "
        "המבוקש.\n\n"
        "יחד עם זאת, התרשמנו מהפרופיל המקצועי ונשמח לשמור את קורות החיים אצלנו. "
        "במידה ותעמוד על הפרק משרה שתהלם את הכישורים והניסיון הרלוונטיים, "
        "נשמח מאוד ליצור קשר.\n\n"
        "שוב תודה, והרבה הצלחה בהמשך הדרך המקצועית.\n\n"
        "בברכה,\nצוות RS Recruiting\n\n"
        f"סבורים שחלה טעות? ניתן לפנות אלינו: {settings.support_email}"
    )
    return {
        "to": to,
        "subject": f"עדכון בנוגע למועמדותך למשרת {job_title} — RS Recruiting",
        "body": plain,
        "html_body": build_application_rejection_html(
            candidate_name=candidate_name,
            job_title=job_title,
        ),
    }


def _decline_email_for(application: Application) -> dict[str, str]:
    candidate = application.candidate
    return build_decline_email(
        to=candidate.email,
        candidate_name=candidate.full_name,
        job_title=application.job.title,
    )


async def queue_decline_email(
    session: AsyncSession, application: Application
) -> dict[str, str]:
    """Queue the decline email for ``application`` and record that it was sent.

    Call inside the decline's ``transactional()`` block, with the application's
    ``candidate`` and ``job`` loaded: the outbox row and the stamp commit with
    the status change, or not at all. An address SES suppressed (a bounce or a
    complaint) gets no email, so no stamp either. Returns the email.
    """
    email = _decline_email_for(application)
    if await queue_email(session, **email) is not None:
        application.decline_emailed_at = datetime.now(timezone.utc)
    return email


async def preview_decline_email(
    application_id: int, session: AsyncSession
) -> DeclineEmailPreview:
    """The decline email this application would get now. Sends nothing."""
    application = await get_by_id_or_raise(
        session,
        Application,
        application_id,
        lambda pk: ApplicationNotFoundError(f"Application with ID {pk} not found"),
        options=[
            selectinload(Application.candidate),  # pyright: ignore[reportArgumentType]
            selectinload(Application.job),  # pyright: ignore[reportArgumentType]
        ],
    )
    email = _decline_email_for(application)
    return DeclineEmailPreview(
        to=email["to"],
        subject=email["subject"],
        html_body=email["html_body"],
        decline_emailed_at=application.decline_emailed_at,
    )
