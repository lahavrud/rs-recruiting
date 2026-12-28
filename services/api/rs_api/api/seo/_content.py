"""Constants and Hebrew copy used by the SEO prerender endpoints."""

SITE_NAME = "RS Recruiting"

# Description and twitter:description truncation limit (Google snippet length).
OG_DESCRIPTION_LIMIT = 160

# Cap on how many jobs we list in the prerendered job board for crawlers.
JOBS_INDEX_LIMIT = 50

# Routes that should never appear in search results: authenticated areas and
# auth flow pages. Public routes (/, /jobs, /jobs/:id) remain crawlable.
DISALLOWED_PATHS = (
    "/admin",
    "/admin/",
    "/company",
    "/company/",
    "/dashboard",
    "/activate",
    "/login",
    "/register",
)

# Hebrew copy for prerendered pages. Mirrors the SPA's `landing.seo.*` and
# `publicJobs.board.*` i18n keys — duplicated here because the prerender
# endpoints run server-side without access to the frontend's locale bundle.
# Keep in sync with frontend/src/locales/he/*.json when wording changes
# (tests/api/test_seo_locale_sync.py checks the landing and nav copy).
HOME_TITLE = "חברת השמה לניהול נכסים ואחזקת מבנים | RS Recruiting"
HOME_HEADLINE = "גיוס לתפקידי ניהול ותפעול מבנים ונכסים"
HOME_DESCRIPTION = (
    "משרד השמה בוטיקי לתפקידי ניהול נכסים, אחזקת מבנים, תפעול וכספים בחברות "
    "נדל״ן. משרות חמות, ליווי אישי וסודיות מלאה למעסיקים."
)

# Home page sections, mirroring frontend/src/locales/he/landing.json (hero,
# sectors, featuredJobs, closing). The SPA's client logos carry no text.
HOME_EYEBROW = "השמה בוטיקית · ניהול ותפעול נכסים"
HOME_STATEMENT = (
    "האנשים הנכונים",
    "מנהלים את הנכסים הנכונים.",
    "אנחנו מחברים ביניהם.",
)
HOME_TAGLINE = (
    "משרד גיוס קטן שמכיר את השוק לעומק.",
    "בלי מאגרים אינסופיים — רק התאמה אישית ומדויקת.",
)
HOME_ALL_JOBS = "לכל המשרות"
HOME_EMPLOYERS_PROMPT = "מעסיקים?"
HOME_EMPLOYERS_LINK = "דברו איתנו"
HOME_SECTORS_TITLE = "אנחנו מגייסים בתחום אחד. לעומק."
HOME_SECTORS_EYEBROW = "תחומי התמחות"
HOME_SECTORS = (
    ("ניהול נכסים", "מנהלי נכסים, מנהלי בניינים, ממונים על מתקנים"),
    ("תחזוקה ותפעול", "טכנאים, מהנדסי מבנים, ראשי צוות תחזוקה"),
    ("ביטחון ואחזקה", "מנהלי ביטחון, רכזי בטיחות, מנהלי מיקור חוץ"),
)
HOME_FEATURED_TITLE = "משרות נבחרות"
HOME_FEATURED_SUBTITLE = (
    "ההזדמנויות הבולטות בלוח כרגע. כל משרה נבדקה ואושרה - "
    "ומאחוריה ליווי אישי, מההגשה ועד החתימה."
)
HOME_FEATURED_VIEW_ALL = "כל המשרות בתחום"
HOME_CLOSING_TITLE = "בואו נמצא את ההתאמה."
HOME_CLOSING_SUBTITLE = "המשרה הנכונה כבר מחכה בלוח. ואם אתם מגייסים - נשמח להכיר."
HOME_CLOSING_COMPANIES_NOTE = "מעסיקים? הגישה לפלטפורמה בהזמנה בלבד -"
HOME_CLOSING_COMPANIES_LINK = "צרו קשר ונתאם שיחה"

# Site-wide nav and footer labels, mirroring `nav.*` and `landing.footer.*`
# (PublicHeader / PublicFooter in AppShell.tsx).
NAV_JOBS = "משרות"
NAV_ARTICLES = "מאמרים"
NAV_ABOUT = "אודות"
NAV_CONTACT = "צרו קשר"
NAV_PRIVACY = "מדיניות פרטיות"
NAV_TERMS = "תנאי שימוש"
FOOTER_COPYRIGHT = "כל הזכויות שמורות."

JOBS_TITLE = "דרושים: משרות ניהול נכסים ואחזקת מבנים | RS Recruiting"
JOBS_HEADLINE = "משרות בתחום ניהול ותפעול מבנים"
JOBS_DESCRIPTION = (
    "משרות פתוחות בניהול נכסים, אחזקה, תפעול וכספים בנדל״ן, בעיקר בגוש דן "
    "והשרון. כל משרה עם טווח שכר וליווי אישי עד החתימה."
)

# /articles — mirrors ArticlesIndexPage.tsx PAGE_TITLE / PAGE_DESCRIPTION.
ARTICLES_TITLE = "מאמרים: קריירה ושכר בניהול נכסים ואחזקה | RS Recruiting"
ARTICLES_HEADLINE = "מאמרים ומדריכים"
ARTICLES_DESCRIPTION = (
    "מדריכים, ניתוחי שוק וטיפים לתפקידים בתחום ניהול ותפעול מבנים ונכסים בישראל."
)

# /about — mirrors frontend/src/locales/he/about.json.
ABOUT_TITLE = "אודות: השמה בוטיקית בניהול נכסים | RS Recruiting"
ABOUT_DESCRIPTION = (
    "הכירו את RS Recruiting — משרד גיוס והשמה בוטיקי המתמחה בניהול ותפעול נכסים ומבנים."
)
ABOUT_HEADLINE = "גיוס שמרגיש אחרת"
ABOUT_STORY_PARAGRAPHS = (
    "אנחנו לא מאמינים שגיוס טוב מתחיל בכמות קורות חיים. הוא מתחיל בשיחה — "
    "בהכרת האדם, הניסיון שלו, וסוג הסביבה שבה הוא פורח.",
    "RS Recruiting הוקם מתוך הבנה שתחום ניהול ותפעול נכסים ומבנים הוא עולם "
    "מקצועי עם שפה, אתגרים וציפיות מאוד ספציפיות. ידע ענפי אמיתי הוא ההבדל "
    "בין התאמה לפגיעה.",
)
ABOUT_VALUES = (
    (
        "מומחיות ענפית",
        "שנות ניסיון בתחום ניהול ותפעול נכסים ומבנים. מדברים את השפה של "
        "המגזר ומבינים מה מעסיקים באמת צריכים.",
    ),
    (
        "תהליך מכוון",
        "כל גיוס מתחיל מהבנה מעמיקה של הצורך. לא מחפשים מי שפנוי — "
        "מחפשים מי שנכון לתפקיד.",
    ),
    (
        "ליווי מלא",
        "נוכחים ממפגש ראשון ועד סגירת ההצעה. עם המעסיק ועם המועמד, יד ביד.",
    ),
)
ABOUT_PROCESS_STEPS = (
    (
        "שלחו קורות חיים",
        "שלחו את קורות החיים שלכם דרך הפלטפורמה ותקבלו אישור קבלה תוך זמן קצר.",
    ),
    (
        "מיון ותיאום אישי",
        "נקיים שיחת היכרות, נבין את הניסיון שלכם ונתאים בין צרכיכם למשרות הרלוונטיות.",
    ),
    (
        "ליווי עד לגיוס",
        "נלווה אתכם לאורך כל הדרך — הכנה לראיונות, משוב שוטף וסגירת ההצעה.",
    ),
)

# /contact — mirrors `contact.*`.
CONTACT_TITLE = "צרו קשר: גיוס עובדים לניהול נכסים | RS Recruiting"
CONTACT_DESCRIPTION = (
    "צרו קשר עם RS Recruiting — משרד גיוס והשמה בוטיקי. נשמח לשמוע מכם."
)
CONTACT_HEADLINE = "נשמח לשמוע מכם"
CONTACT_SUBTITLE = "מעסיקים שמחפשים מועמדים, או מועמדים שרוצים לשמוע עוד — פנו אלינו."
CONTACT_EMAIL = "support@rs-recruiting.com"

# Job-page templates and the organization entity, mirroring locales/he/seo.json
# (`job.*`, `org.*`); the {{x}} placeholders are filled by _meta.py.
JOB_TITLE_TEMPLATE = "דרושים {{title}}"
JOB_TITLE_CITY_TEMPLATE = "דרושים {{title}} ב{{city}}"
JOB_SALARY_TEMPLATE = "שכר {{min}}–{{max}} ₪"
JOB_CTA = "הגשה מהירה וליווי אישי."

ORG_DESCRIPTION = (
    "משרד השמה בוטיקי לתפקידי ניהול נכסים, אחזקת מבנים, תפעול וכספים בחברות "
    "נדל״ן בישראל"
)
ORG_LINKEDIN = "https://www.linkedin.com/company/rs-recruiting"
ORG_AREA_COUNTRY = "ישראל"
# Cities of the open jobs. No street address anywhere: the office is at home.
ORG_AREA_CITIES = ("תל אביב", "בני ברק", "הרצליה", "כפר סבא", "צור יגאל")
ORG_LOGO_PATH = "/logo-512.png"
ARTICLE_BYLINE_TEMPLATE = "מאת: {{name}}"
# Job category hubs (/jobs/category/:slug), mirroring publicJobs.json `hub.*` and
# `board.featured`. The copy per hub lives with the rule in
# rs_shared.services.public.job_categories.
HUBS_LINKS_TITLE = "משרות לפי תחום"
HUB_FEATURED_BADGE = "משרה חמה"
HUB_EMPTY_NOTICE = "אין כרגע משרות פתוחות בתחום הזה."
HUB_ALL_JOBS_LINK = "לכל המשרות הפתוחות"
HUB_ARTICLES_TITLE = "מאמרים קשורים"
HUB_MORE_IN_CATEGORY = "משרות נוספות בתחום"
HUB_JOBS_CRUMB = "משרות"
