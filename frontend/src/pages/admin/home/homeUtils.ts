import { stageCount, WORKSPACE_STAGES } from "@/components/admin/workspace/workspaceStages";
import { JobStatus } from "@/types/enums";
import type { JobApplicationCounts } from "@/types/jobs";

export type LedgerTab = "open" | "closed";

/** A published job is "open"; anything else still listed has candidates in play. */
export function isOpenJob(job: JobApplicationCounts): boolean {
  return job.job_status === JobStatus.PUBLISHED;
}

const [NEW_STAGE, CONTACT_STAGE, REVIEW_STAGE] = WORKSPACE_STAGES;

export function newCount(job: JobApplicationCounts): number {
  return stageCount(job.counts, NEW_STAGE);
}

/** Work waiting on the admin: new CVs, calls to make, checks before sending. */
export function needsAdmin(job: JobApplicationCounts): boolean {
  return (
    isOpenJob(job) &&
    newCount(job) +
      stageCount(job.counts, CONTACT_STAGE) +
      stageCount(job.counts, REVIEW_STAGE) >
      0
  );
}

/** Keeps the API's order (it is already ordered by attention) within each group. */
export function splitJobs(jobs: JobApplicationCounts[]) {
  const open = jobs.filter(isOpenJob);
  return {
    open,
    closed: jobs.filter((j) => !isOpenJob(j)),
    waiting: open.filter(needsAdmin),
    quiet: open.filter((j) => !needsAdmin(j)),
  };
}

export function totalNew(jobs: JobApplicationCounts[]): {
  candidates: number;
  jobs: number;
} {
  const open = jobs.filter(isOpenJob);
  return {
    candidates: open.reduce((sum, j) => sum + newCount(j), 0),
    jobs: open.filter((j) => newCount(j) > 0).length,
  };
}

export type DayPart = "morning" | "afternoon" | "evening" | "night";

const MORNING_FROM = 5;
const NOON = 12;
const EVENING_FROM = 17;
const NIGHT_FROM = 22;

export function dayPart(date: Date): DayPart {
  const h = date.getHours();
  if (h >= MORNING_FROM && h < NOON) return "morning";
  if (h >= NOON && h < EVENING_FROM) return "afternoon";
  if (h >= EVENING_FROM && h < NIGHT_FROM) return "evening";
  return "night";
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
