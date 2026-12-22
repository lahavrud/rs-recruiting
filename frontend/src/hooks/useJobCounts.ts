import { useCallback, useEffect, useSyncExternalStore } from "react";

import { getJobApplicationCounts } from "@/services/adminJobs";
import type { JobApplicationCounts } from "@/types/jobs";

/**
 * The admin's per-job counts as one shared store: the home ledger, the job
 * page and the sidebar badge all read the same answer, components that mount
 * together share one request, and `reload()` (a new request, newest wins)
 * refreshes every consumer. The last answer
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
/** Requests are numbered; an answer older than one already applied is dropped. */
let issued = 0;
let applied = 0;
const listeners = new Set<() => void>();

function emit(next: Snapshot) {
  snapshot = next;
  listeners.forEach((l) => l());
}

function fetchCounts(): Promise<void> {
  const mineGeneration = generation;
  const mine = ++issued;
  const current = () => mineGeneration === generation && mine > applied;
  const request = getJobApplicationCounts()
    .then((data) => {
      if (!current()) return;
      applied = mine;
      emit({ data, error: null });
    })
    .catch((error: unknown) => {
      if (current()) emit({ data: snapshot.data, error });
    })
    .finally(() => {
      if (inFlight === request) inFlight = null;
    });
  inFlight = request;
  return request;
}

/** Mount-time loads share one request. */
function load(): Promise<void> {
  return inFlight ?? fetchCounts();
}

/**
 * Refetch now, always with a new request: one already in flight left before
 * the change that asked for this, so its answer may be stale. The newest
 * request wins; a late older answer cannot overwrite it.
 */
export function reloadJobCounts(): void {
  void fetchCounts();
}

/** Forget the answer (logout, tests). A request still in flight is ignored when it lands. */
export function resetJobCountsCache(): void {
  generation += 1;
  inFlight = null;
  applied = 0;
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
