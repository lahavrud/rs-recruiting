import { useCallback, useEffect, useSyncExternalStore } from "react";

/**
 * One admin answer shared by every component that reads it (the nav badges, the
 * home, the job page): components that mount together share one request, and
 * `reload()` (a new request, newest wins) refreshes every consumer. The last
 * answer is kept (stale-while-revalidate), so a page that mounts shows the
 * previous value at once and it rolls to the fresh one. `reset()` forgets it;
 * AuthContext calls each store's reset on logout.
 */
export interface SharedStore<T> {
  /** `enabled: false` reads the store without fetching (non-admin roles). */
  useStore: (enabled?: boolean) => {
    data: T | null;
    loading: boolean;
    error: unknown;
    reload: () => void;
  };
  /**
   * Refetch now, always with a new request: one already in flight left before
   * the change that asked for this, so its answer may be stale. The newest
   * request wins; a late older answer cannot overwrite it.
   */
  reload: () => void;
  /** Forget the answer (logout, tests). A request still in flight is ignored when it lands. */
  reset: () => void;
}

interface Snapshot<T> {
  data: T | null;
  error: unknown;
}

export function createSharedStore<T>(fetcher: () => Promise<T>): SharedStore<T> {
  let snapshot: Snapshot<T> = { data: null, error: null };
  let inFlight: Promise<void> | null = null;
  let generation = 0;
  // Requests are numbered; an answer older than one already applied is dropped.
  let issued = 0;
  let applied = 0;
  const listeners = new Set<() => void>();

  function emit(next: Snapshot<T>) {
    snapshot = next;
    listeners.forEach((l) => l());
  }

  function fetchNow(): Promise<void> {
    const mineGeneration = generation;
    const mine = ++issued;
    const current = () => mineGeneration === generation && mine > applied;
    const request = fetcher()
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
    return inFlight ?? fetchNow();
  }

  function reload(): void {
    void fetchNow();
  }

  function reset(): void {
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

  function useStore(enabled = true) {
    const { data, error } = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
    useEffect(() => {
      if (enabled) void load();
    }, [enabled]);
    const reloadCb = useCallback(() => reload(), []);
    const loading = enabled && data == null && error == null;
    return { data, loading, error: data != null ? null : error, reload: reloadCb };
  }

  return { useStore, reload, reset };
}
