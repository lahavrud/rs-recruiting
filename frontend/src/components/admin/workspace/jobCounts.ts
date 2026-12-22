import { JobStatus } from "@/types/enums";
import type { JobApplicationCounts } from "@/types/jobs";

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
 * Keeps the API's order (it is already ordered by attention) within each group.
 * "closed" is every job that is not open; the ones waiting for approval lead it.
 */
export function splitJobs(jobs: JobApplicationCounts[]) {
  const open = jobs.filter(isOpenJob);
  const notOpen = jobs.filter((j) => !isOpenJob(j));
  return {
    open,
    closed: [...notOpen.filter(isPendingApproval), ...notOpen.filter((j) => !isPendingApproval(j))],
    waiting: open.filter(needsAdmin),
    quiet: open.filter((j) => !needsAdmin(j)),
  };
}

export function totalNew(jobs: JobApplicationCounts[]): { candidates: number; jobs: number } {
  const open = jobs.filter(isOpenJob);
  return {
    candidates: open.reduce((sum, j) => sum + newCount(j), 0),
    jobs: open.filter((j) => newCount(j) > 0).length,
  };
}

/** The next open job (other than `currentId`) that has candidates waiting for a first look. */
export function nextJobWithNew(jobs: JobApplicationCounts[], currentId: number) {
  return jobs.find((j) => j.job_id !== currentId && isOpenJob(j) && newCount(j) > 0) ?? null;
}
