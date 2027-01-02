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
