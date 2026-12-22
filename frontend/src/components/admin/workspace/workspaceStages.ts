import { ApplicationStatus } from "@/types/enums";

/**
 * The one map of the admin's pipeline: every application status belongs to
 * exactly one stage, and every status and stage has a label and a hue here.
 * Everything in the admin that shows a status or a stage (home strip, job page,
 * candidate record, old application pages) reads it from this module, so no
 * status can render blank. `workspaceStages.test.ts` checks that every
 * `ApplicationStatus` has a stage and a label.
 */

/**
 * The classes a stage paints with (tokens in index.css). Literal strings so
 * Tailwind sees them. `ring` is the circle border, `bar` the bar before a stage
 * name, `tint` a soft fill, `wash` a quieter one for a large open area, `text`
 * a label/count.
 */
export interface StageHue {
  ring: string;
  bar: string;
  tint: string;
  wash: string;
  text: string;
}

const HUES = {
  new: { ring: "border-stage-new", bar: "bg-stage-new", tint: "bg-stage-new-tint", wash: "bg-stage-new-tint/65", text: "text-stage-new-text" },
  contact: { ring: "border-stage-contact", bar: "bg-stage-contact", tint: "bg-stage-contact-tint", wash: "bg-stage-contact-tint/65", text: "text-stage-contact-text" },
  review: { ring: "border-stage-review", bar: "bg-stage-review", tint: "bg-stage-review-tint", wash: "bg-stage-review-tint/65", text: "text-stage-review-text" },
  sent: { ring: "border-stage-sent", bar: "bg-stage-sent", tint: "bg-stage-sent-tint", wash: "bg-stage-sent-tint/65", text: "text-stage-sent-text" },
  // Closed is outside the pipeline's colour story: muted, no hue of its own.
  closed: { ring: "border-admin-muted", bar: "bg-admin-muted", tint: "bg-wash-subtle", wash: "bg-wash-subtle", text: "text-admin-muted" },
} as const satisfies Record<string, StageHue>;

/**
 * The four stages an admin works through, in pipeline order (the home shows
 * these). `statuses` are the backend statuses a stage sums over (the company
 * stage covers everything from "sent" to "offer"); `linkStatus` is what
 * `?stage=` carries to the job page.
 */
export const WORKSPACE_STAGES = [
  {
    key: "new",
    hue: HUES.new,
    statuses: [ApplicationStatus.PENDING_ADMIN_REVIEW],
    linkStatus: ApplicationStatus.PENDING_ADMIN_REVIEW,
  },
  {
    key: "contact",
    hue: HUES.contact,
    statuses: [ApplicationStatus.PENDING_CONTACT],
    linkStatus: ApplicationStatus.PENDING_CONTACT,
  },
  {
    key: "review",
    hue: HUES.review,
    statuses: [ApplicationStatus.IN_ADMIN_REVIEW],
    linkStatus: ApplicationStatus.IN_ADMIN_REVIEW,
  },
  {
    key: "company",
    hue: HUES.sent,
    statuses: [
      ApplicationStatus.APPROVED_BY_ADMIN,
      ApplicationStatus.INTERVIEWING,
      ApplicationStatus.OFFER,
    ],
    linkStatus: ApplicationStatus.APPROVED_BY_ADMIN,
  },
] as const;

export type WorkspaceStage = (typeof WORKSPACE_STAGES)[number];
export type StageKey = WorkspaceStage["key"];

/** Every stage, including "closed" (the job page shows it, the home does not). */
export type JobStageKey = StageKey | "closed";

export interface JobStage {
  key: JobStageKey;
  hue: StageHue;
  statuses: readonly ApplicationStatus[];
}

const CLOSED: JobStage = {
  key: "closed",
  hue: HUES.closed,
  statuses: [
    ApplicationStatus.HIRED,
    ApplicationStatus.REJECTED_BY_COMPANY,
    ApplicationStatus.REJECTED_BY_ADMIN,
    ApplicationStatus.WITHDRAWN,
    ApplicationStatus.JOB_CLOSED,
  ],
};

/** The job page's stage column: the home's stages plus "closed". */
export const JOB_STAGES: readonly JobStage[] = [...WORKSPACE_STAGES, CLOSED];

const STAGE_BY_STATUS = new Map<string, JobStage>(
  JOB_STAGES.flatMap((s) => s.statuses.map((st) => [st, s] as const)),
);

/** The pipeline stage a status belongs to, or null for closed statuses. */
export function stageOfStatus(status: string): StageKey | null {
  const key = STAGE_BY_STATUS.get(status)?.key;
  return key == null || key === "closed" ? null : key;
}

/** Every status belongs to a stage; the terminal ones (and any status this build does not know) to "closed". */
export function stageOf(status: string): JobStageKey {
  return STAGE_BY_STATUS.get(status)?.key ?? "closed";
}

export function stageByKey(key: JobStageKey): JobStage {
  return JOB_STAGES.find((s) => s.key === key) ?? CLOSED;
}

/** i18n key of a stage's name; `short` is the home strip's narrow form. */
export function stageLabelKey(key: JobStageKey, form: "label" | "short" = "label"): string {
  return `admin:workspace.stages.${key}.${form}`;
}

const KNOWN_STATUS = new Set<string>(Object.values(ApplicationStatus));

/** i18n key of a status's label. A status this build does not know still gets a label, never a blank. */
export function statusLabelKey(status: string): string {
  return KNOWN_STATUS.has(status) ? `admin:workspace.status.${status}` : "admin:workspace.status.unknown";
}

/** The hue of a status: its stage's. */
export function statusHue(status: string): StageHue {
  return stageByKey(stageOf(status)).hue;
}

/** Fill and text classes for a status badge (`<StatusBadge colorCls>`). */
export function statusBadgeCls(status: string): string {
  const hue = statusHue(status);
  return `${hue.tint} ${hue.text}`;
}

export function stageCount(
  counts: Record<string, number>,
  stage: WorkspaceStage,
): number {
  return stage.statuses.reduce((sum, st) => sum + (counts[st] ?? 0), 0);
}

/** Job page URL; `status` selects a stage tab, `applicationId` opens a candidate. */
export function jobPath(
  jobId: number,
  opts: { status?: string | null; applicationId?: number } = {},
): string {
  const params = new URLSearchParams();
  if (opts.status) params.set("stage", opts.status);
  if (opts.applicationId != null) params.set("candidate", String(opts.applicationId));
  const qs = params.toString();
  return `/admin/jobs/${jobId}${qs ? `?${qs}` : ""}`;
}
