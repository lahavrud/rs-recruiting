import { WORKSPACE_STAGES } from "@/components/admin/workspace/workspaceStages";
import { ApplicationStatus } from "@/types/enums";

/**
 * The stage column of the job page: the home's four stages plus "closed".
 * Hue classes are literal strings so Tailwind sees them; closed uses the
 * muted text colour because it is not part of the pipeline's colour story.
 */
export type JobStageKey = "new" | "contact" | "review" | "company" | "closed";

interface Hue {
  /** The bar before the stage name. */
  bar: string;
  /** Count and eyebrow text (AA on the admin surfaces). */
  text: string;
  /** Soft fill behind the open stage. */
  tint: string;
}

const HUE_BY_KEY: Record<JobStageKey, Hue> = {
  new: { bar: "bg-stage-new", text: "text-stage-new-text", tint: "bg-stage-new-tint" },
  contact: { bar: "bg-stage-contact", text: "text-stage-contact-text", tint: "bg-stage-contact-tint" },
  review: { bar: "bg-stage-review", text: "text-stage-review-text", tint: "bg-stage-review-tint" },
  company: { bar: "bg-stage-sent", text: "text-stage-sent-text", tint: "bg-stage-sent-tint" },
  closed: { bar: "bg-admin-muted", text: "text-admin-muted", tint: "bg-white/5" },
};

export interface JobStage {
  key: JobStageKey;
  hue: Hue;
  /** The status `?stage=` carries for this stage. */
  linkStatus: ApplicationStatus | null;
}

export const JOB_STAGES: readonly JobStage[] = [
  ...WORKSPACE_STAGES.map((s) => ({
    key: s.key as JobStageKey,
    hue: HUE_BY_KEY[s.key],
    linkStatus: s.linkStatus as ApplicationStatus | null,
  })),
  { key: "closed" as const, hue: HUE_BY_KEY.closed, linkStatus: null },
];

const OPEN_STAGE_OF = new Map<string, JobStageKey>(
  WORKSPACE_STAGES.flatMap((s) => s.statuses.map((st) => [st as string, s.key as JobStageKey] as const)),
);

/** Every status belongs to a stage; the terminal ones belong to "closed". */
export function stageOf(status: string): JobStageKey {
  return OPEN_STAGE_OF.get(status) ?? "closed";
}

/** `?stage=` accepts a stage key or a status (the home links with a status). */
export function stageFromParam(value: string | null): JobStageKey | null {
  if (!value) return null;
  if (JOB_STAGES.some((s) => s.key === value)) return value as JobStageKey;
  const mapped = OPEN_STAGE_OF.get(value);
  if (mapped) return mapped;
  return value in ApplicationStatus ? "closed" : null;
}

export function hueOf(key: JobStageKey): Hue {
  return HUE_BY_KEY[key];
}
