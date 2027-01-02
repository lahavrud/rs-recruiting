import type { components } from "../src/types/generated";

type Schemas = components["schemas"];

/**
 * A signed-in admin for the axe smoke, with no backend: the SPA only decodes the
 * access token for its routing (the API checks the real one), so an unsigned token
 * with the admin role and MFA enrolled opens the admin shell.
 */
function base64url(value: object): string {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

const YEAR_SECONDS = 365 * 24 * 60 * 60;

export const ADMIN_TOKEN = [
  base64url({ alg: "none", typ: "JWT" }),
  base64url({
    sub: "1",
    email: "admin@example.com",
    role: "ADMIN",
    mfa: true,
    exp: Math.floor(Date.now() / 1000) + YEAR_SECONDS,
  }),
  "",
].join(".");

const NOW = new Date().toISOString();

/** Two open jobs: one with new candidates (the sidebar badge, the home's stage links), one quiet. */
export const APPLICATION_COUNTS: Schemas["JobApplicationCounts"][] = [
  {
    job_id: 1,
    company_id: 1,
    title: "מנהל מתקנים בכיר",
    job_status: "PUBLISHED",
    company_name: "פתרונות מתקנים בע״מ",
    counts: {
      PENDING_ADMIN_REVIEW: 3,
      PENDING_CONTACT: 2,
      IN_ADMIN_REVIEW: 1,
      APPROVED_BY_ADMIN: 1,
      INTERVIEWING: 0,
      OFFER: 0,
    },
    new_candidates: [
      { application_id: 1, candidate_id: 1, full_name: "דנה לוי", applied_at: NOW },
      { application_id: 2, candidate_id: 2, full_name: "רועי טל", applied_at: NOW },
      { application_id: 3, candidate_id: 3, full_name: "שירה וקנין", applied_at: NOW },
    ],
    last_application_at: NOW,
    stale: false,
  },
  {
    job_id: 2,
    company_id: 2,
    title: "אחראי משמרת",
    job_status: "PUBLISHED",
    company_name: "מבני הצפון",
    counts: { PENDING_ADMIN_REVIEW: 0, PENDING_CONTACT: 1 },
    new_candidates: [],
    last_application_at: NOW,
    stale: false,
  },
];

function candidate(id: number, full_name: string, over: Partial<Schemas["CandidateListRow"]> = {}): Schemas["CandidateListRow"] {
  return {
    id,
    full_name,
    email: `candidate${id}@example.com`,
    phone: "0500000000",
    has_cv: true,
    is_deleted: false,
    created_at: NOW,
    last_activity: NOW,
    applications: [{ id: id * 10, job_id: 1, job_title: "מנהל אחזקה", status: "PENDING_CONTACT" }],
    match: null,
    ...over,
  };
}

/** The candidates page's list: a CV match, a row with no application, a row with no CV. */
export const CANDIDATES = {
  items: [
    candidate(1, "דנה לוי", { match: { field: "cv", snippet: "…שמונה שנים כמנהל אחזקה במגדלי משרדים…" } }),
    candidate(2, "רועי טל", { applications: [], has_cv: false }),
    candidate(3, "שירה וקנין"),
  ],
  next_cursor: null,
};

/** A long candidates list, 20 a page as the API pages it: `p1`, `p2`, … name the next page. */
export const LONG_LIST_PAGES = 5;
const LONG_LIST_PAGE_SIZE = 20;

export function longCandidatesPage(cursor: string | null) {
  const index = cursor ? Number(cursor.slice(1)) : 0;
  const first = index * LONG_LIST_PAGE_SIZE + 1;
  return {
    items: Array.from({ length: LONG_LIST_PAGE_SIZE }, (_, i) => candidate(first + i, `מועמד ${first + i}`)),
    next_cursor: index + 1 < LONG_LIST_PAGES ? `p${index + 1}` : null,
  };
}

/** One person's page (`/admin/candidates/1`): the profile, one application with a note, and a long-ish history. */
export const PERSON = {
  id: 1,
  full_name: "דנה לוי",
  email: "candidate1@example.com",
  phone: "0500000000",
  resume_path: "resumes/dana.pdf",
  linkedin_url: null,
  created_at: NOW,
  last_activity: NOW,
  deleted_at: null,
  is_deleted: false,
  has_account: true,
};

export const PERSON_APPLICATIONS = {
  items: [
    {
      id: 10,
      job_id: 1,
      candidate_id: 1,
      status: "PENDING_CONTACT",
      resume_path: null,
      created_at: NOW,
      updated_at: NOW,
      job: { id: 1, title: "מנהל אחזקה", company_id: 1, company_name: "אלפא נכסים" },
      candidate: PERSON,
    },
  ],
  next_cursor: null,
};

export const PERSON_NOTES = [
  { id: 1, application_id: 10, author_user_id: 1, author_email: "admin@example.com", body: "שוחחנו, מתאימה למשרה.", is_legacy: false, created_at: NOW, edited_at: null },
];

export const PERSON_HISTORY = {
  items: Array.from({ length: 30 }, (_, i) => ({
    id: i + 1,
    action: i % 3 === 0 ? "candidate.consent" : i % 3 === 1 ? "candidate.resume_view" : "application.status_change",
    actor_user_id: null,
    created_at: NOW,
    detail: i % 3 === 2 ? "PENDING_ADMIN_REVIEW->PENDING_CONTACT" : null,
    ip_address: null,
    target_id: 1,
    target_type: "CandidateProfile",
    job_title: i % 3 === 2 ? "מנהל אחזקה" : null,
  })),
  next_cursor: null,
};

/**
 * Job 1's page (`/admin/jobs/1`): the job, and two new candidates, neither with a note. Its
 * header's title opens the job switcher, which lists job 2 of APPLICATION_COUNTS.
 */
export const JOB: Schemas["JobAdminDetail"] = {
  id: 1,
  company_id: 1,
  company_name: "פתרונות מתקנים בע״מ",
  title: "מנהל מתקנים בכיר",
  short_description: "אחריות מלאה על קמפוס מסחרי פעיל.",
  description: "ניהול קמפוס מסחרי: מיזוג, חשמל, אינסטלציה וניקיון.",
  requirements: [{ text: "5+ שנות ניסיון בניהול מתקנים" }],
  tags: [],
  is_featured: false,
  location: "תל אביב",
  salary_min: 18000,
  salary_max: 25000,
  status: "PUBLISHED",
  created_at: NOW,
  updated_at: NOW,
  company_has_account: true,
  company_contact: { name: "ליאת שפירא", email: "company1@example.com", phone: "0500000201" },
  can_republish: false,
};

function jobApplication(id: number, full_name: string): Schemas["ApplicationWithDetails"] {
  return {
    id,
    job_id: 1,
    candidate_id: id,
    status: "PENDING_ADMIN_REVIEW",
    admin_notes: null,
    service_concept: "שירות טוב הוא זמינות ועמידה בהתחייבויות.",
    salary_expectations: "18,000–22,000 ₪ לחודש",
    strength: "רגוע תחת לחץ ושיטתי",
    growth_area: "לפעמים מרבה לעסוק בפרטים הקטנים",
    pushed_by_admin_id: null,
    decline_emailed_at: null,
    resume_path: `resumes/candidate${id}.pdf`,
    created_at: NOW,
    updated_at: NOW,
    job: JOB,
    candidate: {
      id,
      full_name,
      email: `candidate${id}@example.com`,
      phone: "0500000000",
      resume_path: `resumes/candidate${id}.pdf`,
      linkedin_url: null,
      consent_given_at: NOW,
      consent_policy_version: "2.1",
      tos_accepted_at: NOW,
      tos_version: "2.1",
      created_at: NOW,
      status_emails_off_at: null,
      is_registered: true,
      is_deleted: false,
    },
    candidate_email_suppressed: false,
  };
}

export const JOB_APPLICATIONS = {
  items: [jobApplication(1, "דנה לוי"), jobApplication(2, "רועי טל")],
  next_cursor: null,
};

/** An xref entry's byte offset is always 10 digits. */
const XREF_OFFSET_DIGITS = 10;

/** A valid one-page blank PDF (A4), so the CV sheet renders at its full height. */
export function blankPdf(): Buffer {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] >>",
  ];
  let body = "%PDF-1.4\n";
  const offsets = objects.map((object, i) => {
    const at = body.length;
    body += `${i + 1} 0 obj\n${object}\nendobj\n`;
    return at;
  });
  const xref = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  body += offsets.map((at) => `${String(at).padStart(XREF_OFFSET_DIGITS, "0")} 00000 n \n`).join("");
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(body, "latin1");
}

/**
 * Job 3 (`/admin/jobs/3`): a job closed while it was on the site, with no candidates. Its page
 * shows the closed job's bar ("פרסום מחדש") and, at desktop width, the job's details on the desk.
 */
export const CLOSED_JOB: Schemas["JobAdminDetail"] = {
  ...JOB,
  id: 3,
  title: "Senior Facilities Manager.",
  company_name: "Acme Facilities Co.",
  status: "CLOSED",
  closed_at: NOW,
  can_republish: true,
};
