export type LedgerTab = "open" | "closed";

export type DayPart = "morning" | "afternoon" | "evening";

const MORNING_FROM = 5;
const NOON = 12;
const EVENING_FROM = 17;

export function dayPart(date: Date): DayPart {
  const h = date.getHours();
  if (h >= MORNING_FROM && h < NOON) return "morning";
  if (h >= NOON && h < EVENING_FROM) return "afternoon";
  // "Good night" is a goodbye in Hebrew, so the evening greeting runs until morning.
  return "evening";
}

/** From this many days a waiting candidate is shown as late. */
export const LATE_AFTER_DAYS = 3;

/** Most names listed on a job row before "and N more". */
export const MAX_NAMES = 4;


/**
 * The companies page's tab of companies waiting for approval: the same address
 * the registration email links to (`rs_shared/services/utils/admin_links.py`).
 */
export const PENDING_COMPANIES_PATH = "/admin/companies?view=pending";
