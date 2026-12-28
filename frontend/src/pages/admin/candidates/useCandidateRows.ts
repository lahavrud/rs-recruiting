import { useCallback } from "react";

import { useInfiniteList, type CursorPage } from "@/hooks/useInfiniteList";
import { getCandidate, getCandidateRows } from "@/services/adminCandidates";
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
    /**
     * With deleted people shown, an erased person still belongs on the list: their row stays where
     * it is, scrubbed as the server now has them. Not a reload: the first page is all a reload
     * brings back, and "[מחוק]" sorts elsewhere, so the row would vanish (and the admin lose their
     * place). A CV match goes, since the CV is gone; a job-title match still holds. If the person
     * can't be read (purged since), the row goes.
     */
    markErased: async (id: number) => {
      try {
        const person = await getCandidate(id);
        list.updateItem(
          (row) => row.id === id,
          (row) => ({
            ...row,
            full_name: person.full_name,
            email: person.email,
            phone: person.phone,
            has_cv: person.resume_path != null,
            is_deleted: person.is_deleted,
            match: row.match?.field === "job" ? row.match : null,
          }),
        );
      } catch {
        list.removeItem((row) => row.id === id);
      }
    },
  };
}
