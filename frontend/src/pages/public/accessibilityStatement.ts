/**
 * The accessibility statement (הצהרת נגישות, reg. 35ה of the 2013 service
 * accessibility regulations), as data, so keeping it true is an edit here and
 * in `locales/he/legal.json` → `accessibility`, never in the page.
 *
 * - The dates and the response time are below.
 * - Each list is an array in the locale file: to add a known limitation (or
 *   drop one that was fixed), add or remove a line in `limitations.items`,
 *   then move `updated` to that day.
 *
 * The wording needs Lahav's approval, and the legal questions (exemptions, a
 * coordinator, the back office) are the lawyer's: see the PR that added this.
 */

/** When the statement was last changed; shown at its top. ISO date. */
export const STATEMENT_UPDATED = "2026-12-26";

/** When the site was last checked against the standard. ISO date. */
export const LAST_AUDITED = "2026-12-26";

/** The reply to an accessibility report is promised within this many working days. */
export const RESPONSE_WORKING_DAYS = 5;

/** The statement's sections, in order. Each one is `legal:accessibility.<id>` in the locale file. */
export const STATEMENT_SECTIONS = [
  { id: "standard", kind: "text" },
  { id: "adjustments", kind: "list" },
  { id: "testing", kind: "list" },
  { id: "limitations", kind: "list" },
  { id: "contact", kind: "contact" },
] as const;

export type StatementSection = (typeof STATEMENT_SECTIONS)[number];
