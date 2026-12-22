import {
  stageCount,
  stageOfStatus,
  WORKSPACE_STAGES,
  type StageKey,
  type WorkspaceStage,
} from "@/components/admin/workspace/workspaceStages";
import { ApplicationStatus } from "@/types/enums";
import type { JobApplicationCounts } from "@/types/jobs";

/**
 * The job page's stage column: the home's stages from `workspaceStages.ts`
 * (the single source for statuses and hues) plus "closed", which the home does
 * not show. Nothing else is declared here.
 */
export type JobStageKey = StageKey | "closed";

/** The classes a stage paints with; wider than the home's literal hues so "closed" can have its own. */
export interface StageHue {
  ring: string;
  bar: string;
  tint: string;
  wash: string;
  text: string;
}

export interface JobStage {
  key: JobStageKey;
  hue: StageHue;
  /** Statuses the stage sums over; empty for "closed" (everything else). */
  statuses: readonly ApplicationStatus[];
}

const CLOSED: JobStage = {
  key: "closed",
  // Closed is outside the pipeline's colour story: muted, no hue of its own.
  hue: {
    ring: "border-admin-muted",
    bar: "bg-admin-muted",
    tint: "bg-wash-subtle",
    wash: "bg-wash-subtle",
    text: "text-admin-muted",
  },
  statuses: [],
};

export const JOB_STAGES: readonly JobStage[] = [...WORKSPACE_STAGES, CLOSED];

/** Every status belongs to a stage; the terminal ones belong to "closed". */
export function stageOf(status: string): JobStageKey {
  return stageOfStatus(status) ?? "closed";
}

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
