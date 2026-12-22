import { ApplicationStatus } from "@/types/enums";

/**
 * The four stages an admin works through, in pipeline order. `statuses` are
 * the backend statuses a stage sums over (the company stage covers everything
 * from "sent" to "offer"); `linkStatus` is what `?stage=` carries to the job page.
 */
/**
 * Stage hue classes (tokens in index.css). Literal strings so Tailwind sees
 * them. `ring` is the circle border, `tint` its fill, `text` a label/count.
 */
const HUES = {
  new: { ring: "border-stage-new", tint: "bg-stage-new-tint", text: "text-stage-new-text" },
  contact: { ring: "border-stage-contact", tint: "bg-stage-contact-tint", text: "text-stage-contact-text" },
  review: { ring: "border-stage-review", tint: "bg-stage-review-tint", text: "text-stage-review-text" },
  sent: { ring: "border-stage-sent", tint: "bg-stage-sent-tint", text: "text-stage-sent-text" },
} as const;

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
