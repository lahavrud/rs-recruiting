import { ApplicationStatus } from "@/types/enums";

/**
 * Stage hue classes (tokens in index.css). Literal strings so Tailwind sees
 * them. `ring` is the circle border, `bar` the bar before a stage name, `tint`
 * a soft fill, `wash` a quieter one for a large open area, `text` a label/count.
 */
const HUES = {
  new: { ring: "border-stage-new", bar: "bg-stage-new", tint: "bg-stage-new-tint", wash: "bg-stage-new-tint/65", text: "text-stage-new-text" },
  contact: { ring: "border-stage-contact", bar: "bg-stage-contact", tint: "bg-stage-contact-tint", wash: "bg-stage-contact-tint/65", text: "text-stage-contact-text" },
  review: { ring: "border-stage-review", bar: "bg-stage-review", tint: "bg-stage-review-tint", wash: "bg-stage-review-tint/65", text: "text-stage-review-text" },
  sent: { ring: "border-stage-sent", bar: "bg-stage-sent", tint: "bg-stage-sent-tint", wash: "bg-stage-sent-tint/65", text: "text-stage-sent-text" },
} as const;

/**
 * The four stages an admin works through, in pipeline order. `statuses` are
 * the backend statuses a stage sums over (the company stage covers everything
 * from "sent" to "offer"); `linkStatus` is what `?stage=` carries to the job page.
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

const STAGE_BY_STATUS = new Map<string, StageKey>(
  WORKSPACE_STAGES.flatMap((s) => s.statuses.map((st) => [st, s.key] as const)),
);

/** The stage a status belongs to, or null for closed/rejected statuses. */
export function stageOfStatus(status: string): StageKey | null {
  return STAGE_BY_STATUS.get(status) ?? null;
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
