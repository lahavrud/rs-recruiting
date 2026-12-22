import type { StatusSegmentConfig } from "@/components/admin/StatusSegmentedControl";
import { statusHue } from "@/components/admin/workspace/workspaceStages";
import { ApplicationStatus } from "@/types/enums";

/** Admin-settable statuses — excludes the system-driven JOB_CLOSED/WITHDRAWN. */
export const ALL_STATUSES = [
  ApplicationStatus.PENDING_ADMIN_REVIEW,
  ApplicationStatus.PENDING_CONTACT,
  ApplicationStatus.IN_ADMIN_REVIEW,
  ApplicationStatus.APPROVED_BY_ADMIN,
  ApplicationStatus.REJECTED_BY_ADMIN,
  ApplicationStatus.HIRED,
];

export const TERMINAL_STATUSES = new Set<string>([
  ApplicationStatus.REJECTED_BY_ADMIN,
  ApplicationStatus.HIRED,
]);

/** Segment styling for the status pills: each status in its stage's hue (`workspaceStages.ts`). */
export const APPLICATION_STATUS_SEGMENT_CONFIG: Record<string, StatusSegmentConfig> = Object.fromEntries(
  Object.values(ApplicationStatus).map((status) => {
    const hue = statusHue(status);
    return [status, { sliderCls: `${hue.tint} border-transparent`, activeCls: hue.text, dotCls: hue.bar }];
  }),
);
