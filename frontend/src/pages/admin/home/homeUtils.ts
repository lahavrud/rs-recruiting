import { isOpenJob } from "@/components/admin/workspace/jobCounts";
import type { JobApplicationCounts, NewCandidate } from "@/types/jobs";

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
/**
 * From this many days a candidate still waiting for a first look is no longer
 * "new": the home lists them apart, by date, and the status line counts them
 * separately. Their status is unchanged (the job page still shows them as new).
 */
export const LONG_WAIT_DAYS = 30;
/** Most names listed on a job row before "and N more". */
export const MAX_NAMES = 4;

/** A job's pending candidates, split at LONG_WAIT_DAYS. Each part keeps the API's order (oldest first). */
export function splitWaiting(candidates: NewCandidate[], now: Date) {
  const recent: NewCandidate[] = [];
  const long: NewCandidate[] = [];
  for (const c of candidates) (daysSince(c.applied_at, now) < LONG_WAIT_DAYS ? recent : long).push(c);
  return { recent, long };
}

/**
 * The status line's numbers, over open jobs: recent candidates and the jobs they
 * are on, and how many have waited LONG_WAIT_DAYS or more.
 */
export function homeTotals(jobs: JobApplicationCounts[], now: Date) {
  let candidates = 0;
  let withRecent = 0;
  let longWaiting = 0;
  for (const job of jobs.filter(isOpenJob)) {
    const { recent, long } = splitWaiting(job.new_candidates, now);
    candidates += recent.length;
    longWaiting += long.length;
    if (recent.length > 0) withRecent += 1;
  }
  return { candidates, jobs: withRecent, longWaiting };
}

export type HomeTotals = ReturnType<typeof homeTotals>;
