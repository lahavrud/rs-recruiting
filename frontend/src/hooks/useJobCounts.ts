import { getJobApplicationCounts } from "@/services/adminJobs";
import type { JobApplicationCounts } from "@/types/jobs";

import { createSharedStore } from "./sharedStore";

/**
 * The admin's per-job counts as one shared store (`sharedStore.ts`): the home
 * ledger, the job page and the sidebar badge all read the same answer, and a
 * move on the job page reloads every one of them. Cleared on logout.
 */
const store = createSharedStore<JobApplicationCounts[]>(getJobApplicationCounts);

export const reloadJobCounts = store.reload;
export const resetJobCountsCache = store.reset;

/** `enabled: false` reads the store without fetching (non-admin roles). */
export function useJobCounts(enabled = true) {
  return store.useStore(enabled);
}
