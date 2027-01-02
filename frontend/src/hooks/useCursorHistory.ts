import { useCallback, useEffect, useRef, useState } from "react";

import axios from "axios";

import type { CursorPage } from "./useInfiniteList";

const HISTORY_PAGE = 50;

/** One page of a record's history; `cursor` is null for the first. */
export type HistoryFetcher<T> = (
  params: { cursor: string | null; limit: number },
  signal?: AbortSignal,
) => Promise<CursorPage<T>>;

/** A record's history as `HistoryList` shows it. */
export interface HistoryState<T> {
  /** Null while the first page loads. */
  events: T[] | null;
  /** The first page failed. */
  error: boolean;
  /** A later page failed; what is listed stays. */
  moreError: boolean;
  hasMore: boolean;
  isLoadingMore: boolean;
  loadMore: () => Promise<void>;
  /** Asks for the first page again, after it failed. */
  reload: () => void;
}

/**
 * A record's history (a person's, an application's), newest first, 50 at a time. A failed first
 * page is `error`; a failed later page is `moreError` and keeps what is already listed, so "more"
 * can simply be pressed again (on a poor connection the admin must not lose what was on screen).
 * `key` is the record: a new one starts over. The fetcher is read when a page is asked for, so
 * an inline arrow does not refetch on every render.
 */
export function useCursorHistory<T>(
  key: number,
  fetchPage: HistoryFetcher<T>,
): HistoryState<T> {
  const [events, setEvents] = useState<T[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const [moreError, setMoreError] = useState(false);
  const [isLoadingMore, setLoadingMore] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const fetchRef = useRef(fetchPage);
  useEffect(() => {
    fetchRef.current = fetchPage;
  });

  useEffect(() => {
    const controller = new AbortController();
    fetchRef
      .current({ cursor: null, limit: HISTORY_PAGE }, controller.signal)
      .then((page) => {
        setEvents(page.items);
        setCursor(page.next_cursor);
      })
      .catch((err: unknown) => {
        if (!axios.isCancel(err)) setError(true);
      });
    return () => controller.abort();
  }, [key, attempt]);

  const reload = useCallback(() => {
    setError(false);
    setEvents(null);
    setAttempt((n) => n + 1);
  }, []);

  const loadMore = useCallback(async () => {
    if (cursor == null) return;
    setLoadingMore(true);
    setMoreError(false);
    try {
      const page = await fetchRef.current({ cursor, limit: HISTORY_PAGE });
      setEvents((prev) => [...(prev ?? []), ...page.items]);
      setCursor(page.next_cursor);
    } catch {
      setMoreError(true);
    } finally {
      setLoadingMore(false);
    }
  }, [cursor]);

  return { events, error, moreError, hasMore: cursor != null, isLoadingMore, loadMore, reload };
}
