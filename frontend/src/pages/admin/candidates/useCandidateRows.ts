import { useCallback } from "react";

import { type CursorPage } from "@/hooks/useInfiniteList";
import { useKeptInfiniteList } from "@/hooks/useListPlace";
import { getCandidate, getCandidateRows } from "@/services/adminCandidates";
import type { CandidateListRow } from "@/types/candidates";
import { normalizeQuery } from "@/utils/phoneSearch";

import { API_SORT, type CandidatesQuery, ERASED_NAME } from "./candidatesUtils";

const HTTP_NOT_FOUND = 404;

const rowKey = (row: CandidateListRow) => row.id;

/** The candidates list's scope in the kept list places. */
const LIST_PLACE = "admin-candidates";

const statusOf = (err: unknown) => (err as { response?: { status?: number } } | null)?.response?.status;

/**
 * The candidates page's data: people for the URL's search, filters and sort, keyset pages from
 * the server. Any change of the query refetches from the first page; Back to the list shows the
 * rows it had, where it was.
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
  // Keyed, so a row kept in place after an erase isn't listed again when its new sort position
  // comes up on a later page. Kept per history entry, so Back from a person's page returns to the
  // same rows at the same place (#1344).
  const list = useKeptInfiniteList<CandidateListRow>(LIST_PLACE, fetcher, { keyOf: rowKey });
  return {
    rows: list.items,
    isLoading: list.isLoading,
    isFetchingMore: list.isFetchingMore,
    hasMore: list.hasMore,
    error: list.error,
    // Not named *Ref: the hooks lint would then read every field of this object as a ref.
    loadMoreAt: list.sentinelRef,
    reload: list.reload,
    // Both erase callbacks run after `erasePerson` has reset the kept places; the row on screen is
    // then current, so the list keeps its place when it leaves (`markCurrent`).
    forget: (id: number) => {
      list.removeItem((row) => row.id === id);
      list.markCurrent();
    },
    /**
     * With deleted people shown, an erased person still belongs on the list: their row stays where
     * it is, scrubbed as the server now has them. Not a reload: the first page is all a reload
     * brings back, and "[מחוק]" sorts elsewhere, so the row would vanish (and the admin lose their
     * place). When paging reaches their new position, the list's key drops the repeat. A CV match
     * goes, since the CV is gone; a job-title match still holds. Until the next reload the kept row
     * may not fit the filters (a CV filter, a name search) and its activity date may be stale: the
     * price of keeping it in place.
     *
     * Only a 404 on the read-back means the person is gone (purged since), and then the row goes.
     * Any other failure leaves the erase done, so the row stays, scrubbed here.
     */
    markErased: async (id: number) => {
      let scrub: Pick<CandidateListRow, "full_name" | "email" | "phone" | "has_cv">;
      try {
        const person = await getCandidate(id);
        scrub = { full_name: person.full_name, email: person.email, phone: person.phone, has_cv: person.resume_path != null };
      } catch (err) {
        if (statusOf(err) === HTTP_NOT_FOUND) {
          list.removeItem((row) => row.id === id);
          list.markCurrent();
          return;
        }
        scrub = { full_name: ERASED_NAME, email: "", phone: null, has_cv: false };
      }
      list.updateItem(
        (row) => row.id === id,
        (row) => ({ ...row, ...scrub, is_deleted: true, match: row.match?.field === "job" ? row.match : null }),
      );
      list.markCurrent();
    },
  };
}
