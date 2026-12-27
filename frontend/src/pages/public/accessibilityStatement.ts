/**
 * The accessibility statement (הצהרת נגישות, reg. 35ה of the 2013 service
 * accessibility regulations), as data, so keeping it true is an edit here and
 * in `locales/he/legal.json` → `accessibility`, never in the page.
 *
 * - The dates and the fix deadline are below.
 * - Each list is an array in the locale file: to add a known limitation (or
 *   drop one that was fixed), add or remove a line in `limitations.items`,
 *   then move `updated` to that day.
 *
 * What the regulations require (התשע"ג-2013, as amended 2017): the statement and its
 * contents are reg. 35ה; the 60-day fix window is 35א(ד); a coordinator is only for 25+
 * employees (91(א)), so the page names a contact, not a person. The duty itself is
 * waived for an עוסק פטור or an average turnover up to 100,000 NIS (35ו(ז)).
 */

/** When the statement was last changed; shown at its top. ISO date. */
export const STATEMENT_UPDATED = "2026-12-27";

/** When the site was last checked against the standard. ISO date. */
export const LAST_AUDITED = "2026-12-27";

/**
 * A reported deviation is fixed within a reasonable time and in any case within this many
 * days of the report (reg. 35א(ד)(1)). The reply itself ("תוך שבוע") is plain text in the
 * locale file: the regulations set no reply deadline.
 */
export const FIX_MAX_DAYS = 60;

/** The statement's sections, in order. Each one is `legal:accessibility.<id>` in the locale file. */
export const STATEMENT_SECTIONS = [
  { id: "standard", kind: "text" },
  { id: "adjustments", kind: "list" },
  { id: "testing", kind: "list" },
  { id: "limitations", kind: "list" },
  { id: "contact", kind: "contact" },
] as const;

export type StatementSection = (typeof STATEMENT_SECTIONS)[number];

/**
 * A date-only ISO string ("2026-12-27") as a long Hebrew date. Read as UTC and shown as UTC,
 * so a visitor west of Greenwich does not see the day before (`formatDateLong` would).
 */
export function formatStatementDate(iso: string): string {
  return new Date(iso).toLocaleDateString("he-IL", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}
