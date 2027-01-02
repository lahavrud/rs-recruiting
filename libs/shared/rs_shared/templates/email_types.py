# ruff: noqa: E501
"""The built-in content of every email, one ``EmailType`` per kind.

Keyed by email type, not by template: a type may later have several stored
templates, and each is an ``EmailBlocks`` rendered in place of ``default``
(see ``email.render_email``). ``editable`` and ``fields`` are data for that
later work and are not read by any send path yet.

The wording is the HTML wording; the plain text is a rendering of the same
blocks. ``subject`` is what is sent (and the HTML ``<title>``).
"""

from rs_shared.templates.email_blocks import (
    STATUS_UPDATES,
    Button,
    Details,
    DigestJobs,
    EmailBlocks,
    EmailType,
    Heading,
    LinkLine,
    NumberedList,
    Para,
    Rule,
    SignOff,
    SupportLine,
)

_LINK_NOTE = "הקישור תקף ל-{ttl_hours} שעות"


def _t(
    id: str,
    subject: str,
    preheader: str,
    blocks: tuple,
    *,
    editable: bool = False,
    fields: tuple[str, ...] = (),
    opt_out: str | None = None,
) -> tuple[str, EmailType]:
    return id, EmailType(
        id, EmailBlocks(subject, preheader, blocks), editable, fields, opt_out
    )


EMAIL_TYPES: dict[str, EmailType] = dict(
    [
        # ---- editable: candidate- and company-facing --------------------
        _t(
            "application_received",
            "מועמדותך למשרת '{job}' התקבלה",
            "קיבלנו את מועמדותך למשרת {job}. נחזור אליך בקרוב.",
            (
                Heading("מועמדותך התקבלה"),
                Para("שלום {name},"),
                Para(
                    "קיבלנו את מועמדותך למשרת {job:strong}.\n"
                    "הצוות יבחן את פרטיך בקרוב ונחזור אליך עם עדכון."
                ),
                Rule("28px 0"),
                Para("אין צורך לשלוח את המועמדות שוב — הכל אצלנו.", "note", "0"),
            ),
            editable=True,
            fields=("name", "job"),
        ),
        _t(
            "application_rejection",
            "עדכון בנוגע למועמדותך למשרת {job} — RS Recruiting",
            "עדכון בנוגע למועמדותך למשרת {job}.",
            (
                Heading("עדכון בנוגע למועמדותך"),
                Para("{name} שלום,"),
                Para(
                    "ראשית, אנו רוצים להודות לך על הזמן שהשקעת בהגשת המועמדות ועל העניין שגילית בתפקיד."
                ),
                Para(
                    "לאחר בחינה מעמיקה של קורות החיים מול צרכי הלקוח, הרינו לעדכנך כי בשלב זה הוחלט\n"
                    "לבחון מועמדים שרקעם התעסוקתי תואם באופן מדויק יותר את הפרופיל המבוקש."
                ),
                Para(
                    "יחד עם זאת, התרשמנו מהפרופיל המקצועי ונשמח לשמור את קורות החיים אצלנו.\n"
                    "במידה ותעמוד על הפרק משרה שתהלם את הכישורים והניסיון הרלוונטיים, נשמח מאוד ליצור קשר.",
                    margin="0 0 28px",
                ),
                Rule("0 0 20px"),
                Para("שוב תודה, והרבה הצלחה בהמשך הדרך המקצועית.", "sign", "0 0 4px"),
                SignOff(),
                Rule("0 0 16px"),
                SupportLine("סבורים שחלה טעות? ניתן לפנות אלינו ישירות:"),
            ),
            editable=True,
            fields=("name", "job"),
            opt_out=STATUS_UPDATES,
        ),
        _t(
            "job_closed_candidate",
            "עדכון בנוגע למועמדותך למשרת {job} — RS Recruiting",
            "המשרה {job} נסגרה.",
            (
                Heading("עדכון בנוגע למועמדותך"),
                Para("{name} שלום,"),
                Para("תודה על מועמדותך ועל העניין שגילית בתפקיד\n{job:copper}."),
                Para(
                    "לצערנו, המשרה נסגרה. הדבר אינו קשור לפרופיל שלך אלא נובע מנסיבות פנימיות —\n"
                    "כגון איוש המשרה או שינוי בצרכי הגיוס.",
                    margin="0 0 28px",
                ),
                Rule("0 0 20px"),
                Para(
                    "נשמח לשמור את קורות החיים שלך ולפנות אליך כשתעמוד על הפרק משרה שתתאים לכישוריך.",
                    "sign",
                    "0 0 4px",
                ),
                SignOff(),
                Rule("0 0 16px"),
                SupportLine("לשאלות נוספות, ניתן לפנות אלינו ישירות:"),
            ),
            editable=True,
            fields=("name", "job"),
            opt_out=STATUS_UPDATES,
        ),
        _t(
            "candidate_welcome",
            "ברוכים הבאים ל-RS Recruiting",
            "החשבון שלכם פעיל. עיינו במשרות הפתוחות והתחילו להגיש.",
            (
                Heading("ברוכים הבאים ל-RS Recruiting"),
                Para(
                    "החשבון שלכם פעיל. הנה כמה דברים שכדאי לעשות עכשיו:",
                    margin="0 0 20px",
                ),
                NumberedList(
                    (
                        "עיינו במשרות הפתוחות והגישו מועמדות",
                        "מלאו את הפרופיל האישי והעלו קורות חיים",
                        "עקבו אחרי סטטוס ההגשות שלכם באזור האישי",
                    )
                ),
                Button("למשרות הפתוחות", "jobs_url", margin="28px 0 0"),
                Rule("28px 0"),
                LinkLine("לניהול הפרופיל וההגשות שלכם", "profile_url"),
            ),
            editable=True,
        ),
        _t(
            "approval",
            "בקשת ההרשמה שלכם אושרה – RS Recruiting",
            "בקשת ההרשמה של {company} אושרה. לחצו להפעלת החשבון.",
            (
                Heading("הבקשה אושרה — ברוכים הבאים"),
                Para(
                    "בקשת ההרשמה של\n{company:copper}\n"
                    "אושרה. מצורף לאימייל זה החוזה החתום לתיקייתכם."
                ),
                Para(
                    "לחצו על הכפתור להפעלת החשבון ותחילת פרסום משרות.",
                    margin="0 0 24px",
                ),
                Button("הפעלת החשבון", "activation_url"),
                Rule("28px 0"),
                Para(
                    "לאחר ההפעלה תוכלו להתחבר ולהתחיל לפרסם משרות באופן מיידי.",
                    "note",
                    "0",
                ),
            ),
            editable=True,
            fields=("company",),
        ),
        _t(
            "rejection",
            "בקשת ההרשמה נדחתה – RS Recruiting",
            "עדכון בנוגע לבקשת ההרשמה של {company}.",
            (
                Heading("עדכון בנוגע לבקשת ההרשמה"),
                Para("בקשת ההרשמה של\n{company:copper}\nלא אושרה בשלב זה."),
                Para(
                    "אם אתם סבורים שמדובר בטעות, אנא צרו קשר עם צוות RS Recruiting ונשמח לבחון את הבקשה מחדש.",
                    "aside",
                    "0",
                ),
            ),
            editable=True,
            fields=("company",),
        ),
        _t(
            "job_contact",
            "פנייה בנוגע למשרה — RS Recruiting",
            "פנייה ממנהל המערכת בנוגע למשרת {job}.",
            (
                Heading("פנייה בנוגע למשרה"),
                Para("שלום {company:copper},", margin="0 0 8px", sep="\n"),
                Para("פנייה זו נשלחה בנוגע למשרת {job:strong}.", margin="0 0 20px"),
                Rule("0 0 20px"),
                Para("{note}", margin="0 0 20px", when="note"),
                Rule("0 0 20px"),
                Para("לשאלות נוספות, אנא פנו לצוות RS Recruiting.", "note", "0"),
            ),
            editable=True,
            fields=("company", "job", "note"),
        ),
        # Company-facing, about its own posting: essential (no opt-out). Not
        # editable yet; they may become editable with the stored templates.
        _t(
            "job_approved",
            "המשרה '{job}' אושרה ופורסמה — RS Recruiting",
            "המשרה מוצגת עכשיו בלוח המשרות ופתוחה להגשת מועמדות.",
            (
                Heading("המשרה אושרה ופורסמה"),
                Para(
                    "המשרה מוצגת מעכשיו בלוח המשרות של RS Recruiting, ומועמדים יכולים להגיש אליה מועמדות.",
                    margin="0 0 20px",
                ),
                Rule("0 0 20px"),
                Details(
                    (
                        ("כותרת המשרה", "{job}", "title"),
                        ("מיקום", "{location}", ""),
                    ),
                    margin="0 0 20px",
                ),
                Para(
                    "צוות RS Recruiting בוחן כל מועמדות, ומועמדים מתאימים יופיעו בעמוד המשרה בחשבון החברה.",
                    margin="0 0 24px",
                ),
                Button("לניהול המשרות", "jobs_url", margin=None),
                Rule("28px 0"),
                Para(
                    "ניתן לעדכן את פרטי המשרה בכל עת מעמוד המשרות.",
                    "note",
                    "0",
                ),
            ),
        ),
        _t(
            "job_rejected",
            "המשרה '{job}' לא אושרה לפרסום — RS Recruiting",
            "המשרה לא תוצג בלוח המשרות. ניתן לפרסם משרה חדשה עם הפרטים המעודכנים.",
            (
                Heading("המשרה לא אושרה לפרסום"),
                Para(
                    "המשרה נבדקה ולא אושרה לפרסום בשלב זה, ולכן לא תוצג בלוח המשרות.",
                    margin="0 0 20px",
                ),
                Rule("0 0 20px"),
                Details(
                    (
                        ("כותרת המשרה", "{job}", "title"),
                        ("מיקום", "{location}", ""),
                    ),
                    margin="0 0 20px",
                ),
                Para(
                    "כדי לפרסם את המשרה, יש ליצור משרה חדשה עם הפרטים המתוקנים בעמוד המשרות.\n"
                    "גם המשרה החדשה תיבדק לפני פרסומה.",
                    margin="0 0 24px",
                ),
                Button("לניהול המשרות", "jobs_url", margin=None),
                Rule("28px 0 16px"),
                SupportLine("לבירור הסיבה או לכל שאלה, ניתן לפנות אלינו:"),
            ),
        ),
        _t(
            "invite",
            "הזמנה להרשמה ל-RS Recruiting",
            "הוזמנתם להצטרף לפלטפורמת RS Recruiting. הקישור תקף לשעתיים.",
            (
                Heading("הוזמנתם להצטרף ל-RS Recruiting"),
                Para("שלום {contact_name},", when="contact_name"),
                Para(
                    "קיבלתם הזמנה אישית להירשם לפלטפורמת RS Recruiting ולהתחיל לפרסם משרות ולמצוא את המועמדים הנכונים."
                ),
                Button("השלמת תהליך ההרשמה", "registration_url"),
                Rule("28px 0"),
                Para(
                    "הקישור תקף לשעתיים בלבד. לאחר מכן יש לפנות לצוות RS Recruiting לקבלת הזמנה חדשה.",
                    "note",
                    "0",
                ),
            ),
            editable=True,
            fields=("contact_name",),
        ),
        # ---- locked: security, legal and admin-only ---------------------
        _t(
            "password_reset",
            "איפוס סיסמה — RS Recruiting",
            "לחצו להגדרת סיסמה חדשה. הקישור תקף ל-{ttl_minutes} דקות.",
            (
                Heading("איפוס סיסמה"),
                Para(
                    "קיבלנו בקשה לאיפוס הסיסמה לחשבונכם ב-RS Recruiting. לחצו על הכפתור כדי להגדיר סיסמה חדשה."
                ),
                Button("איפוס הסיסמה", "reset_url"),
                Rule("28px 0"),
                Para(
                    "הקישור תקף ל-{ttl_minutes} דקות בלבד.", "note", "0 0 8px", sep="\n"
                ),
                Para(
                    "אם לא ביקשתם איפוס סיסמה — התעלמו מהמייל הזה. הסיסמה הנוכחית לא תשתנה.",
                    "note",
                    "0",
                ),
            ),
        ),
        _t(
            "candidate_activation",
            "הפעלת חשבון מועמד – RS Recruiting",
            "עוד צעד אחד — לחצו להפעלת החשבון ולתחילת השימוש בפלטפורמה.",
            (
                Heading("עוד צעד אחד — הפעילו את החשבון"),
                Para(
                    "תודה שנרשמתם ל-RS Recruiting. לאחר ההפעלה תוכלו לעקוב אחרי כל ההגשות שלכם, לנהל את הפרופיל ולהגיש מועמדות למשרות חדשות."
                ),
                Button("הפעלת החשבון", "activation_url"),
                Rule("28px 0"),
                Para(
                    _LINK_NOTE + ". אם פג תוקפו, ניתן לבקש קישור חדש מדף ההתחברות.",
                    "note",
                    "0 0 8px",
                    sep="\n",
                ),
                Para(
                    "אם לא יזמתם הרשמה — פשוט התעלמו מהמייל הזה. לא בוצעה אף פעולה בחשבונכם.",
                    "note",
                    "0",
                ),
            ),
        ),
        _t(
            "mfa_security_notice",
            "{title} — RS Recruiting",
            "{message}",
            (
                Heading("{title}"),
                Para("{message}"),
                Para("{when}", "note", "0 0 8px", layout="tight"),
                Rule("28px 0"),
                Para(
                    "לא אתם? החליפו מיד את הסיסמה ופנו אלינו: {support_email}",
                    "note",
                    "0",
                ),
            ),
            fields=("title", "message", "when"),
        ),
        _t(
            "account_deletion_confirmation",
            "בקשה למחיקת החשבון שלכם — יש לאשר",
            "קיבלנו בקשה למחיקת חשבונכם. לחצו לאישור — הפעולה בלתי הפיכה.",
            (
                Heading("בקשה למחיקת החשבון שלכם"),
                Para(
                    "קיבלנו בקשה למחיקת חשבונכם ב-RS Recruiting. לאישור המחיקה לחצו על הכפתור."
                ),
                Para(
                    "פעולה זו בלתי הפיכה — כל הנתונים האישיים שלכם יימחקו לצמיתות.",
                    "body_muted",
                    "0 0 20px",
                ),
                Button("אישור מחיקת החשבון", "confirm_url"),
                Rule("28px 0"),
                Para("הקישור תקף ל-24 שעות בלבד.", "note", "0 0 8px", sep="\n"),
                Para(
                    "אם לא ביקשתם למחוק את החשבון — התעלמו מהמייל הזה. החשבון שלכם לא יימחק.",
                    "note",
                    "0",
                ),
            ),
        ),
        _t(
            "data_export_ready",
            "ייצוא הנתונים שלכם מוכן – RS Recruiting",
            "הנתונים האישיים שביקשתם מוכנים להורדה. הקישור תקף לשעות ספורות.",
            (
                Heading("הנתונים שלכם מוכנים להורדה"),
                Para(
                    "ייצוא הנתונים האישיים שביקשתם הוכן. הוא מכיל את פרטי הפרופיל שלכם ואת כל ההגשות."
                ),
                Button("הורדת הנתונים", "download_url"),
                Rule("28px 0"),
                Para(
                    "הקישור תקף ל-{ttl_hours} שעות בלבד ויפוג לאחר הורדה ראשונה.",
                    "note",
                    "0",
                ),
            ),
        ),
        _t(
            "new_registration",
            "בקשת הרשמה חדשה ממתינה לאישור – RS Recruiting",
            "{company} השלימה את ההרשמה וממתינה לאישור.",
            (
                Heading("חברה חדשה ממתינה לאישור"),
                Para(
                    "{company:copper} השלימה את תהליך ההרשמה וממתינה לאישורכם.",
                    margin="0 0 20px",
                ),
                Rule("0 0 20px"),
                Details(
                    (
                        ("שם חברה", "{company:copper}", ""),
                        ("ח.פ", "{company_id}", ""),
                        ("כתובת", "{address}", ""),
                        ("איש קשר", "{contact_name}", ""),
                        ('דוא"ל', "{email}", ""),
                        ("נייד", "{mobile}", ""),
                    ),
                    margin="0 0 24px",
                ),
                Button("מעבר לניהול חברות", "admin_url", margin=None),
            ),
        ),
        _t(
            "new_job",
            "משרה חדשה ממתינה לאישור – RS Recruiting",
            "{company} פרסמה משרה חדשה: {job}.",
            (
                Heading("משרה חדשה ממתינה לאישור"),
                Rule("0 0 20px"),
                Details(
                    (
                        ("כותרת המשרה", "{job}", "title"),
                        ("חברה", "{company:copper}", ""),
                        ("מיקום", "{location}", ""),
                        ("מזהה", "#{job_id}", ""),
                    )
                ),
                Button("מעבר לניהול משרות", "admin_url", margin=None),
            ),
        ),
        _t(
            "job_updated",
            "פרסום משרה עודכן – RS Recruiting",
            "המשרה {job} של {company} עודכנה.",
            (
                Heading("פרסום משרה עודכן"),
                Rule("0 0 20px"),
                Details(
                    (
                        ("כותרת", "{job}", "title"),
                        ("חברה", "{company:copper}", ""),
                        ("מיקום", "{location}", ""),
                        ("מזהה", "#{job_id}", ""),
                        ("סטטוס", "{status}", ""),
                    )
                ),
                Button(
                    "מעבר לניהול משרות",
                    "admin_url",
                    margin=None,
                    wide=False,
                    centered=False,
                ),
            ),
        ),
        _t(
            "admin_application_digest",
            "סיכום מועמדויות יומי — {count}",
            "{count} מאז הסיכום הקודם.",
            (
                Heading("סיכום מועמדויות יומי", margin="0 0 8px"),
                Para(
                    "{received} {count:strong}\nמאז הסיכום הקודם.",
                    margin="0 0 20px",
                    layout="flow",
                ),
                Rule("0 0 20px"),
                DigestJobs(),
                Button("מעבר לניהול מועמדויות", "admin_url", margin=None),
            ),
        ),
    ]
)
