import type { StatusSegmentConfig } from "@/components/admin/StatusSegmentedControl";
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

/** Segment styling for the status pills, mirroring Jobs' STATUS_SEGMENT_CONFIG palette. */
export const APPLICATION_STATUS_SEGMENT_CONFIG: Record<string, StatusSegmentConfig> = {
  [ApplicationStatus.PENDING_ADMIN_REVIEW]: {
    sliderCls: "bg-copper/10 border-copper/25",
    activeCls: "text-copper",
    dotCls: "bg-copper/65",
  },
  [ApplicationStatus.PENDING_CONTACT]: {
    sliderCls: "bg-info/10 border-info/25",
    activeCls: "text-info",
    dotCls: "bg-info/65",
  },
  [ApplicationStatus.IN_ADMIN_REVIEW]: {
    sliderCls: "bg-warning/10 border-warning/25",
    activeCls: "text-warning",
    dotCls: "bg-warning/65",
  },
  [ApplicationStatus.APPROVED_BY_ADMIN]: {
    sliderCls: "bg-success/10 border-success/25",
    activeCls: "text-success",
    dotCls: "bg-success/65",
  },
  [ApplicationStatus.REJECTED_BY_ADMIN]: {
    sliderCls: "bg-danger/10 border-danger/25",
    activeCls: "text-danger",
    dotCls: "bg-danger/65",
  },
  [ApplicationStatus.HIRED]: {
    sliderCls: "bg-hired/10 border-hired/25",
    activeCls: "text-hired",
    dotCls: "bg-hired/65",
  },
};
