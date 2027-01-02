import { useCursorHistory } from "@/hooks/useCursorHistory";
import { getApplicationActivity } from "@/services/adminApplications";

/** One application's history (its moves, CV and notes), newest first, 50 at a time. */
export function useApplicationHistory(applicationId: number) {
  return useCursorHistory(applicationId, (params, signal) => getApplicationActivity(applicationId, params, signal));
}
