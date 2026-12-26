import { JobStatus } from "@/types/enums";
import type { JobApplicationCounts, NewCandidate } from "@/types/jobs";

import { stageCount, WORKSPACE_STAGES } from "./workspaceStages";

/**
 * Pure helpers over the per-job counts (`GET /api/admin/jobs/application-counts`).
 * One definition of "open job" and "waiting for the admin", shared by the home
 * ledger, the job page switcher and next-job offer, and the sidebar badge.
 */

const [NEW_STAGE, CONTACT_STAGE, REVIEW_STAGE] = WORKSPACE_STAGES;

/** A published job is "open"; anything else still listed has candidates in play. */
export function isOpenJob(job: JobApplicationCounts): boolean {
  return job.job_status === JobStatus.PUBLISHED;
}

export function newCount(job: JobApplicationCounts): number {
  return stageCount(job.counts, NEW_STAGE);
}

/** Work waiting on the admin: new CVs, calls to make, checks before sending. */
export function needsAdmin(job: JobApplicationCounts): boolean {
  return (
    isOpenJob(job) &&
    newCount(job) + stageCount(job.counts, CONTACT_STAGE) + stageCount(job.counts, REVIEW_STAGE) > 0
  );
}

/** A company-posted job waiting for the admin's approval. */
export function isPendingApproval(job: JobApplicationCounts): boolean {
  return job.job_status === JobStatus.PENDING_APPROVAL;
}

/**
 * Keeps the API's order (oldest pending candidate first) within each group, with one
 * change to "waiting": jobs with new candidates (under LONG_WAIT_DAYS) lead it, by
 * their oldest new one, so a job holding only a long-waiting backlog never sits above
 * fresh work. "closed" is every job that is not open; the ones waiting for approval lead it.
 */
export function splitJobs(jobs: JobApplicationCounts[], now: Date) {
  const open = jobs.filter(isOpenJob);
  const notOpen = jobs.filter((j) => !isOpenJob(j));
  return {
    open,
    closed: [...notOpen.filter(isPendingApproval), ...notOpen.filter((j) => !isPendingApproval(j))],
    waiting: byNewWork(open.filter(needsAdmin), now),
    quiet: open.filter((j) => !needsAdmin(j)),
  };
}

/** Whole calendar days between two instants (0 = same day). */
export function daysSince(iso: string, now: Date): number {
  const a = new Date(iso);
  const start = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const MS_PER_DAY = 86_400_000;
  return Math.max(0, Math.round((start(now) - start(a)) / MS_PER_DAY));
}

/**
 * From this many days a candidate still waiting for a first look is no longer
 * "new": the home lists them apart, by date, the status line counts them
 * separately and the sidebar badge leaves them out. Their status is unchanged:
 * the job page and the stage counts still show them as new.
 */
export const LONG_WAIT_DAYS = 30;

/** A job's pending candidates, split at LONG_WAIT_DAYS. Each part keeps the API's order (oldest first). */
export function splitWaiting(candidates: NewCandidate[], now: Date) {
  const recent: NewCandidate[] = [];
  const long: NewCandidate[] = [];
  for (const c of candidates) {
    if (daysSince(c.applied_at, now) < LONG_WAIT_DAYS) recent.push(c);
    else long.push(c);
  }
  return { recent, long };
}

/**
 * New candidates over open jobs (the home's status line and the sidebar badge):
 * those under LONG_WAIT_DAYS and the jobs they are on, plus how many have waited
 * longer, which the status line names apart.
 */
export function totalNew(jobs: JobApplicationCounts[], now: Date) {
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

export type NewTotals = ReturnType<typeof totalNew>;

/** Jobs with new candidates first, by their oldest new one; the rest after, in the order given (a stable sort). */
function byNewWork(jobs: JobApplicationCounts[], now: Date): JobApplicationCounts[] {
  const oldestNew = (j: JobApplicationCounts) => {
    const [first] = splitWaiting(j.new_candidates, now).recent;
    return first ? new Date(first.applied_at).getTime() : Infinity;
  };
  return jobs
    .map((job) => ({ job, key: oldestNew(job) }))
    .sort((a, b) => (a.key === b.key ? 0 : a.key < b.key ? -1 : 1))
    .map(({ job }) => job);
}

/** The next open job (other than `currentId`) that has candidates waiting for a first look. */
export function nextJobWithNew(jobs: JobApplicationCounts[], currentId: number) {
  return jobs.find((j) => j.job_id !== currentId && isOpenJob(j) && newCount(j) > 0) ?? null;
}
