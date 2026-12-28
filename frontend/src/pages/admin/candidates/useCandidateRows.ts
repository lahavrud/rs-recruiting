import { useCallback } from "react";

import { useInfiniteList, type CursorPage } from "@/hooks/useInfiniteList";
import { getCandidateRows } from "@/services/adminCandidates";
import type { CandidateListRow } from "@/types/candidates";
import { normalizeQuery } from "@/utils/phoneSearch";

import { API_SORT, type CandidatesQuery } from "./candidatesUtils";

/**
 * The candidates page's data: people for the URL's search, filters and sort, keyset pages from
 * the server. Any change of the query refetches from the first page.
 */
export function useCandidateRows(query: CandidatesQuery) {
  const { q, stage, job, hasCv, noApplications, deleted, sort } = query;
  const fetcher = useCallback(
    (cursor: string | null): Promise<CursorPage<CandidateListRow>> =>
      getCandidateRows({
        cursor,
        q: normalizeQuery(q) || undefined,
        stage: stage ?? undefined,
        job_id: job ?? undefined,
        has_cv: hasCv || undefined,
        no_applications: noApplications || undefined,
        include_deleted: deleted || undefined,
        sort: API_SORT[sort],
      }),
    [q, stage, job, hasCv, noApplications, deleted, sort],
  );
  const list = useInfiniteList<CandidateListRow>(fetcher);
  return {
    rows: list.items,
    isLoading: list.isLoading,
    isFetchingMore: list.isFetchingMore,
    hasMore: list.hasMore,
    error: list.error,
    // Not named *Ref: the hooks lint would then read every field of this object as a ref.
    loadMoreAt: list.sentinelRef,
    reload: list.reload,
    forget: (id: number) => list.removeItem((row) => row.id === id),
  };
}
