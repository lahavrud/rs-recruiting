import { useCallback, useEffect, useSyncExternalStore } from "react";

import { getJobApplicationCounts } from "@/services/adminJobs";
import type { JobApplicationCounts } from "@/types/jobs";

/**
 * The admin's per-job counts as one shared store: the home ledger, the job
 * page and the sidebar badge all read the same answer, concurrent callers
 * share one request, and `reload()` refreshes every consumer. The last answer
 * is kept (stale-while-revalidate), so a page that mounts shows the previous
 * numbers at once and they roll to the fresh ones. Cleared on logout.
 */
interface Snapshot {
  data: JobApplicationCounts[] | null;
  error: unknown;
}

let snapshot: Snapshot = { data: null, error: null };
let inFlight: Promise<void> | null = null;
let generation = 0;
const listeners = new Set<() => void>();

function emit(next: Snapshot) {
  snapshot = next;
  listeners.forEach((l) => l());
}

function load(): Promise<void> {
  if (inFlight) return inFlight;
  const mine = generation;
  const request = getJobApplicationCounts()
    .then((data) => {
      if (mine === generation) emit({ data, error: null });
    })
    .catch((error: unknown) => {
      if (mine === generation) emit({ data: snapshot.data, error });
    })
    .finally(() => {
      if (inFlight === request) inFlight = null;
    });
  inFlight = request;
  return request;
}

/** Refetch now. A request already in flight is reused, and a late one cannot overwrite a newer answer. */
export function reloadJobCounts(): void {
  void load();
}

/** Forget the answer (logout, tests). A request still in flight is ignored when it lands. */
export function resetJobCountsCache(): void {
  generation += 1;
  inFlight = null;
  emit({ data: null, error: null });
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
const getSnapshot = () => snapshot;

/** `enabled: false` reads the store without fetching (non-admin roles). */
export function useJobCounts(enabled = true) {
  const { data, error } = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  useEffect(() => {
    if (enabled) void load();
  }, [enabled]);
  const reload = useCallback(() => reloadJobCounts(), []);
  const loading = enabled && data == null && error == null;
  return { data, loading, error: data ? null : error, reload };
}
