import { JobStatus } from "@/types/enums";

export const JOB_STATUS_COLORS: Record<string, string> = {
  [JobStatus.PENDING_APPROVAL]: "bg-warning/10 text-warning",
  [JobStatus.PUBLISHED]: "bg-success/10 text-success",
  [JobStatus.CLOSED]: "bg-white/8 text-white/45",
};
