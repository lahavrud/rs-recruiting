import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Server response shape produced by the backend's `CursorPage[T]` envelope
 * (see `src/core/infrastructure/pagination.py`).
 */
export interface CursorPage<T> {
  items: T[];
  next_cursor: string | null;
}

export type CursorFetcher<T> = (cursor: string | null) => Promise<CursorPage<T>>;

export interface UseInfiniteListResult<T> {
  items: T[];
  isLoading: boolean;
  isFetchingMore: boolean;
  hasMore: boolean;
  error: Error | null;
  /** Attach to a sentinel element at the bottom of the list. */
  sentinelRef: (node: HTMLElement | null) => void;
  /** Re-fetch the first page. Useful after mutations or filter changes. */
  reload: () => void;
  /** Append a single item to the head of the list. */
  prependItem: (item: T) => void;
  /**
   * Replace one matching item. Pass either the full new item, or an updater
   * function that receives the current item — use the function form when only
   * a few fields change so joined/derived fields aren't lost.
   */
  updateItem: (predicate: (item: T) => boolean, next: T | ((prev: T) => T)) => void;
  /** Remove all items matching a predicate. */
  removeItem: (predicate: (item: T) => boolean) => void;
  /**
   * What is loaded now, to hand back later as `initial` (see `useListPlace`), or null while the
   * list isn't settled: page 1 loading, failed, or being refetched for a new fetcher. Seeding
   * that would show a finished list that never fetches (no loading state, no error, no cursor).
   */
  snapshot: () => ListSnapshot<T> | null;
}

/** The loaded items and the cursor to continue from: enough to show a list again exactly as it was. */
export interface ListSnapshot<T> {
  items: T[];
  cursor: string | null;
  hasMore: boolean;
}

interface State<T> {
  items: T[];
  cursor: string | null;
  hasMore: boolean;
  isLoading: boolean;
  isFetchingMore: boolean;
  error: Error | null;
}

/** `items` then `more`, less what `keyOf` says is already listed. */
function appendPage<T>(items: T[], more: T[], keyOf?: (item: T) => string | number): T[] {
  if (!keyOf) return [...items, ...more];
  const listed = new Set(items.map(keyOf));
  return [...items, ...more.filter((item) => !listed.has(keyOf(item)))];
}

function seededState<T>(seed: ListSnapshot<T>): State<T> {
  return { items: seed.items, cursor: seed.cursor, hasMore: seed.hasMore, isLoading: false, isFetchingMore: false, error: null };
}

function initialState<T>(): State<T> {
  return {
    items: [],
    cursor: null,
    hasMore: true,
    isLoading: true,
    isFetchingMore: false,
    error: null,
  };
}

export interface UseInfiniteListOptions<T> {
  /**
   * An item's identity. When given, a page appended by load-more drops items
   * already listed. Pass it when an item kept in place after a change (an
   * `updateItem` that moves it in the server's sort) can come back on a later
   * page: without it that item is listed twice, with duplicate React keys.
   */
  keyOf?: (item: T) => string | number;
  /**
   * Opt-in: start from these items instead of fetching the first page, and page on from their
   * cursor. For a list shown again as it was left (Back to it, `useListPlace`). Read on mount
   * only; a later change of the fetcher loads from the first page as usual.
   */
  initial?: ListSnapshot<T> | null;
}

/**
 * Cursor-paginated infinite list driven by an `IntersectionObserver` sentinel.
 *
 * Memoize your fetcher with `useCallback` and depend on filter values — the
 * hook resets and refetches whenever the fetcher identity changes.
 */
export function useInfiniteList<T>(
  fetcher: CursorFetcher<T>,
  { keyOf, initial }: UseInfiniteListOptions<T> = {},
): UseInfiniteListResult<T> {
  const [state, setState] = useState<State<T>>(() => (initial ? seededState(initial) : initialState<T>()));
  // The fetcher the seeded items belong to: the mount's. Its first-page fetch is skipped (also
  // when the effect runs twice, as under StrictMode); any other fetcher loads as usual.
  const seededFor = useRef<CursorFetcher<T> | null>(initial ? fetcher : null);

  const fetcherRef = useRef(fetcher);
  const keyOfRef = useRef(keyOf);
  const inFlight = useRef(false);
  // Bumped by every first-page (replace) fetch. A response whose generation is
  // no longer current belongs to a superseded sort/filter: it is dropped, so
  // neither its items nor its cursor (minted under the old sort key — the
  // backend rejects it as `invalid_cursor`) leak into the new list.
  const generation = useRef(0);
  const stateRef = useRef(state);

  useEffect(() => {
    fetcherRef.current = fetcher;
  }, [fetcher]);
  useEffect(() => {
    keyOfRef.current = keyOf;
  }, [keyOf]);
  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  const fetchPage = useCallback(
    async (
      nextCursor: string | null,
      replace: boolean,
      showLoading = true,
    ): Promise<void> => {
      // Only load-more is deduplicated. A first-page fetch must never be
      // skipped: it supersedes whatever is in flight (#1180).
      if (!replace && inFlight.current) return;
      if (replace) generation.current += 1;
      const gen = generation.current;
      inFlight.current = true;
      setState((prev) =>
        replace
          ? { ...prev, isLoading: showLoading, error: null }
          : { ...prev, isFetchingMore: true, error: null },
      );
      try {
        const page = await fetcherRef.current(nextCursor);
        if (gen !== generation.current) return;
        setState((prev) => ({
          ...prev,
          items: replace ? page.items : appendPage(prev.items, page.items, keyOfRef.current),
          cursor: page.next_cursor,
          hasMore: page.next_cursor != null,
          isLoading: false,
          isFetchingMore: false,
          error: null,
        }));
      } catch (err) {
        if (gen !== generation.current) return;
        const wrapped = err instanceof Error ? err : new Error(String(err));
        setState((prev) => ({
          ...prev,
          isLoading: false,
          isFetchingMore: false,
          error: wrapped,
        }));
      } finally {
        // A superseded request must not release the current one's slot.
        if (gen === generation.current) inFlight.current = false;
      }
    },
    [],
  );

  // Reset + load whenever the fetcher identity changes (filters/sort/page
  // mount). Keep the previous items visible until the new page arrives —
  // if we already have items (e.g. toggling sort), skip the loading state
  // entirely so the list swaps in place instead of flashing to a skeleton.
  useEffect(() => {
    if (seededFor.current === fetcher) return;
    seededFor.current = null;
    const hadItems = stateRef.current.items.length > 0;
    setState((prev) => ({ ...initialState<T>(), items: prev.items }));
    void fetchPage(null, true, !hadItems);
  }, [fetcher, fetchPage]);

  // Observer for the bottom-of-list sentinel.
  const observerRef = useRef<IntersectionObserver | null>(null);
  const sentinelRef = useCallback(
    (node: HTMLElement | null) => {
      observerRef.current?.disconnect();
      observerRef.current = null;
      if (!node) return;
      const observer = new IntersectionObserver(
        (entries) => {
          if (!entries[0]?.isIntersecting || inFlight.current) return;
          const current = stateRef.current;
          if (current.hasMore && current.cursor != null) {
            void fetchPage(current.cursor, false);
          }
        },
        { rootMargin: "200px 0px" },
      );
      observer.observe(node);
      observerRef.current = observer;
    },
    [fetchPage],
  );

  useEffect(
    () => () => {
      observerRef.current?.disconnect();
      observerRef.current = null;
    },
    [],
  );

  const reload = useCallback(() => {
    const hadItems = stateRef.current.items.length > 0;
    setState((prev) => ({ ...initialState<T>(), items: prev.items }));
    void fetchPage(null, true, !hadItems);
  }, [fetchPage]);

  const prependItem = useCallback((item: T) => {
    setState((prev) => ({ ...prev, items: [item, ...prev.items] }));
  }, []);

  const updateItem = useCallback(
    (predicate: (item: T) => boolean, next: T | ((prev: T) => T)) => {
      setState((prev) => ({
        ...prev,
        items: prev.items.map((item) =>
          predicate(item)
            ? typeof next === "function"
              ? (next as (p: T) => T)(item)
              : next
            : item,
        ),
      }));
    },
    [],
  );

  const removeItem = useCallback((predicate: (item: T) => boolean) => {
    setState((prev) => ({
      ...prev,
      items: prev.items.filter((item) => !predicate(item)),
    }));
  }, []);

  const snapshot = useCallback((): ListSnapshot<T> | null => {
    const { items, cursor, hasMore } = stateRef.current;
    // A settled list has `hasMore` exactly when it has a cursor (`next_cursor != null`). More to
    // load with no cursor is only the state before page 1 lands: a first page loading or failed,
    // or a refetch in flight (both reset to `initialState`, the refetch keeping the old items).
    if (hasMore && cursor == null) return null;
    return { items, cursor, hasMore };
  }, []);

  // Defensive: if React ever hands back undefined initial state in a
  // pathological reload, fall back to safe defaults rather than crashing
  // the host component.
  const items = state?.items ?? [];

  return {
    items,
    isLoading: state?.isLoading ?? true,
    isFetchingMore: state?.isFetchingMore ?? false,
    hasMore: state?.hasMore ?? false,
    error: state?.error ?? null,
    sentinelRef,
    reload,
    prependItem,
    updateItem,
    removeItem,
    snapshot,
  };
}
