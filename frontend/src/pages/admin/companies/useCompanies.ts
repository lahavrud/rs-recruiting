import { useCallback, useMemo } from "react";

import { useAdminOverview } from "@/hooks/useAdminOverview";
import { useInfiniteList, type CursorPage } from "@/hooks/useInfiniteList";
import { useJobCounts } from "@/hooks/useJobCounts";
import { adminCreateCompany, getActiveCompanies } from "@/services/adminCompanies";
import type { CompanyProfileAdminCreate } from "@/types/auth";
import type { ActiveCompanyRead } from "@/types/companies";

import { type CompanyOrder, type CompanySort, openJobsByCompany } from "./companiesUtils";

/**
 * The companies list's data: the active companies in the chosen order (keyset pages, sorted by
 * the server: "joined" is the profile's `created_at`), their open jobs from the shared
 * job-counts store (the home's and the sidebar's, so the numbers agree), and the section counts
 * from the overview. A new sort refetches from the first page. `create` adds a company (the page
 * then opens it, so the list is read again on the way back).
 */
export function useCompanies(sort: CompanySort, order: CompanyOrder) {
  const fetcher = useCallback(
    (cursor: string | null): Promise<CursorPage<ActiveCompanyRead>> =>
      getActiveCompanies({ cursor, sort: sort === "joined" ? "created_at" : "name", order }),
    [sort, order],
  );
  const list = useInfiniteList<ActiveCompanyRead>(fetcher);
  const { data: jobs, error: jobsError, reload: reloadJobs } = useJobCounts();
  const openJobs = useMemo(() => (jobs ? openJobsByCompany(jobs) : null), [jobs]);
  const { data: overview, reload: reloadOverview } = useAdminOverview();

  return {
    companies: list.items,
    isLoading: list.isLoading,
    isFetchingMore: list.isFetchingMore,
    error: list.error,
    // Not named *Ref: the hooks lint would then read every field of this object as a ref.
    loadMoreAt: list.sentinelRef,
    reload: () => {
      list.reload();
      reloadJobs();
    },
    /** null until the job counts load (or when they fail: `jobsFailed`). */
    openJobs,
    jobsFailed: jobsError != null,
    counts: {
      active: overview?.stats.active_companies ?? null,
      invites: overview?.inbox.pending_invites ?? null,
    },
    reloadCounts: reloadOverview,
    create: (body: CompanyProfileAdminCreate) => adminCreateCompany(body),
  };
}
