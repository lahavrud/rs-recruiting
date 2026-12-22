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

/** Whole calendar days between two instants (0 = same day). */
export function daysSince(iso: string, now: Date): number {
  const a = new Date(iso);
  const start = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const MS_PER_DAY = 86_400_000;
  return Math.max(0, Math.round((start(now) - start(a)) / MS_PER_DAY));
}

/** From this many days a waiting candidate is shown as late. */
export const LATE_AFTER_DAYS = 3;
/** Most names listed on a job row before "and N more". */
export const MAX_NAMES = 4;
