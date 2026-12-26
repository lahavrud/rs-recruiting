import { useCallback, useRef, useState } from "react";

import { useTranslation } from "react-i18next";

import { useInfiniteList, type CursorPage } from "@/hooks/useInfiniteList";
import { useToast } from "@/hooks/useToast";
import { approveCompany, getPendingCompanies, rejectCompany } from "@/services/adminCompanies";
import type { PendingCompanyRead } from "@/types/companies";

/**
 * Companies that registered and wait for the admin: approve (sends the activation link; again
 * for one already approved) or reject (deletes the registration). `onChange` runs after either,
 * so the counts that include them reload.
 */
export function usePendingCompanyList(onChange: () => void) {
  const { t } = useTranslation("admin");
  const toast = useToast();
  const fetcher = useCallback(
    (cursor: string | null): Promise<CursorPage<PendingCompanyRead>> => getPendingCompanies({ cursor }),
    [],
  );
  const list = useInfiniteList<PendingCompanyRead>(fetcher);
  const [approvingId, setApprovingId] = useState<number | null>(null);
  // Approved in this visit, before the list reloads; `invitation_sent` covers the rest.
  const [approvedIds, setApprovedIds] = useState<ReadonlySet<number>>(new Set());
  const approvingRef = useRef<number | null>(null);

  const isInvitationSent = (row: PendingCompanyRead) => row.invitation_sent || approvedIds.has(row.user.id);

  async function approve(row: PendingCompanyRead) {
    if (approvingRef.current !== null) return;
    const again = isInvitationSent(row);
    approvingRef.current = row.user.id;
    setApprovingId(row.user.id);
    try {
      await approveCompany(row.user.id);
      setApprovedIds((prev) => new Set(prev).add(row.user.id));
      toast.success(t(again ? "admin:companies.resendApprovalToast" : "admin:companies.approvedToast"));
      onChange();
    } catch {
      toast.error(t("admin:companies.approveError"));
    } finally {
      approvingRef.current = null;
      setApprovingId(null);
    }
  }

  /** Resolves true when the company is gone, so the caller closes its confirmation. */
  async function reject(row: PendingCompanyRead): Promise<boolean> {
    try {
      await rejectCompany(row.user.id);
      list.removeItem((c) => c.user.id === row.user.id);
      toast.success(t("admin:companies.rejectedToast"));
      onChange();
      return true;
    } catch {
      toast.error(t("admin:companies.rejectError"));
      return false;
    }
  }

  return {
    rows: list.items,
    isLoading: list.isLoading,
    error: list.error,
    reload: list.reload,
    // Not named *Ref: the hooks lint would then read every field of this object as a ref.
    loadMoreAt: list.sentinelRef,
    isFetchingMore: list.isFetchingMore,
    approvingId,
    isInvitationSent,
    approve,
    reject,
  };
}
