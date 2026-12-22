import {
  JOB_STAGES,
  stageCount,
  stageOf,
  type JobStageKey,
  type WorkspaceStage,
} from "@/components/admin/workspace/workspaceStages";
import { ApplicationStatus } from "@/types/enums";
import type { JobApplicationCounts } from "@/types/jobs";

/**
 * The job page's reading of the stage map in `workspaceStages.ts` (the single
 * source for statuses, stages, labels and hues): the URL parameter and the
 * counts from the counts endpoint. Nothing is declared here.
 */

const VALID_STATUS = new Set<string>(Object.values(ApplicationStatus));

/** `?stage=` accepts a stage key or a status (the home links with a status). */
export function stageFromParam(value: string | null): JobStageKey | null {
  if (!value) return null;
  if (JOB_STAGES.some((s) => s.key === value)) return value as JobStageKey;
  if (!VALID_STATUS.has(value)) return null;
  return stageOf(value);
}

/**
 * Stage counts from the counts endpoint (whole job, not just the loaded page).
 * "closed" has none there, so it is null until the list itself is loaded.
 */
export function stageCountsOfRow(row: JobApplicationCounts | undefined): Record<JobStageKey, number | null> {
  const out = {} as Record<JobStageKey, number | null>;
  for (const s of JOB_STAGES) {
    out[s.key] = row && s.key !== "closed" ? stageCount(row.counts, s as WorkspaceStage) : null;
  }
  return out;
}
