import { useCallback, useLayoutEffect, useRef, useState } from "react";

import { useLocation, useNavigationType } from "react-router-dom";

import {
  type CursorFetcher,
  type ListSnapshot,
  useInfiniteList,
  type UseInfiniteListOptions,
  type UseInfiniteListResult,
} from "./useInfiniteList";

/** Where a list was left: the rows it had loaded (and the cursor after them) and how far `<main>` was scrolled. */
interface ListPlace {
  /** The entry's query string when it was left; a place is only for the same address. */
  search: string;
  list: ListSnapshot<unknown>;
  scrollTop: number;
}

/**
 * Places by list and history entry (`location.key`), oldest first. In memory only: the rows
 * carry people's details, which stay out of the browser's storage, so a reload starts the list
 * over at the top.
 */
const places = new Map<string, ListPlace>();
/** A few lists' worth of Back; the oldest goes first. */
export const MAX_PLACES = 10;

const placeId = (scope: string, key: string) => `${scope}|${key}`;

/**
 * Bumped by every reset. A list still on screen when places are reset (an erase from the search
 * dialog opened over it) holds rows from before the change; it keeps no place when it leaves
 * unless it has since loaded page 1 again or said its rows are current (`markCurrent`).
 */
let generation = 0;

/** Forgets every kept place: on logout, and after a change that leaves kept rows wrong. */
export function resetListPlaces(): void {
  places.clear();
  generation += 1;
}

/** The admin shell's scroll container: plain pages scroll in `<main>`, not the window. */
function scrollPane(): HTMLElement | null {
  return document.getElementById("main-content");
}

/**
 * `useInfiniteList`, plus the list's place kept per history entry: Back (or Forward) to it shows
 * the same rows at the same offset instead of page 1 at the top. Opt-in per list, under its own
 * `scope` name; the other lists use `useInfiniteList` as before.
 *
 * Restores only on a POP (the browser's Back/Forward, or `navigate(-1)`) to an entry left with a
 * place, at the same address. A PUSH or REPLACE (a nav link, a filter) starts over. The rows come
 * back as they were left, with no request, and paging continues from their cursor. The offset is
 * set in a layout effect, once the restored rows are in the DOM and before the first paint, so
 * nothing jumps; it is an instant set, never a smooth scroll (reduced motion has nothing to skip).
 */
export interface KeptInfiniteListResult<T> extends UseInfiniteListResult<T> {
  /**
   * The rows on screen are current after a reset of the kept places: call it once the list has
   * applied a change itself (its own row menu's erase), so it keeps its place when it leaves.
   * It covers that one reset only: rows already stale from an earlier one stay stale.
   */
  markCurrent: () => void;
}

export function useKeptInfiniteList<T>(
  scope: string,
  fetcher: CursorFetcher<T>,
  options: Omit<UseInfiniteListOptions<T>, "initial"> = {},
): KeptInfiniteListResult<T> {
  const location = useLocation();
  const navigationType = useNavigationType();
  // Decided once, on mount: a later render (a filter change) must not restore again.
  const [restored] = useState<ListPlace | null>(() => {
    if (navigationType !== "POP") return null;
    const place = places.get(placeId(scope, location.key));
    return place && place.search === location.search ? place : null;
  });
  // The generation the rows on screen are from: the mount's (fresh or restored rows), then that
  // of each page 1 as it lands, taken when its request started (one in flight across a reset may
  // hold the rows from before it).
  const seen = useRef(generation);
  const tracked = useCallback<CursorFetcher<T>>(
    async (cursor) => {
      const at = generation;
      const page = await fetcher(cursor);
      if (cursor == null) seen.current = at;
      return page;
    },
    [fetcher],
  );
  const list = useInfiniteList(tracked, {
    ...options,
    initial: restored?.list as ListSnapshot<T> | undefined,
  });
  const markCurrent = useCallback(() => {
    // Re-arm only if the reset this change caused is the one reset since the rows were current. An
    // earlier one (an erase from the search dialog over the list) left a row on screen as it was,
    // and this list's own change doesn't make that row current.
    if (seen.current === generation - 1) seen.current = generation;
  }, []);

  // The entry the list is on when it leaves: a filter change replaces the entry (a new key).
  const where = useRef({ key: location.key, search: location.search });
  const snapshot = useRef(list.snapshot);
  useLayoutEffect(() => {
    where.current = { key: location.key, search: location.search };
    snapshot.current = list.snapshot;
  }, [location.key, location.search, list.snapshot]);

  const restoreTop = restored?.scrollTop ?? null;
  useLayoutEffect(() => {
    const pane = scrollPane();
    if (pane && restoreTop != null) pane.scrollTop = restoreTop;
    let lastTop = pane?.scrollTop ?? 0;
    const onScroll = () => {
      lastTop = pane?.scrollTop ?? 0;
    };
    pane?.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      pane?.removeEventListener("scroll", onScroll);
      // The pane is still in the DOM while its content unmounts; the last scroll seen is the fallback.
      const scrollTop = pane?.isConnected ? pane.scrollTop : lastTop;
      const id = placeId(scope, where.current.key);
      places.delete(id);
      // Rows from before a reset (an erase elsewhere): keep no place, so Back loads afresh.
      if (seen.current !== generation) return;
      // Not settled (page 1 loading, failed, or refetching for a new filter): keep no place, so
      // Back loads this entry afresh instead of seeding a list that would never fetch.
      const list = snapshot.current();
      if (!list) return;
      places.set(id, { search: where.current.search, list, scrollTop });
      while (places.size > MAX_PLACES)
        places.delete(places.keys().next().value as string);
    };
  }, [scope, restoreTop]);

  return { ...list, markCurrent };
}
