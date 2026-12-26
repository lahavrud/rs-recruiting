import { useCallback, useRef, useState } from "react";

import { useTranslation } from "react-i18next";

import { useInfiniteList, type CursorPage } from "@/hooks/useInfiniteList";
import { reloadPendingCompanies, usePendingCompanies } from "@/hooks/usePendingCompanies";
import { useToast } from "@/hooks/useToast";
import { approveCompany, getPendingCompanies, rejectCompany } from "@/services/adminCompanies";
import type { PendingCompanyRead } from "@/types/companies";

/**
 * Companies not yet active: those awaiting the admin's approval first, then the approved ones
 * whose activation link is out (marked "sent") or expired unused (waiting on the admin again).
 * Approve sends the link (a new one for those); reject deletes the registration.
 *
 * `awaiting` counts only those awaiting approval, from the nav badge's store, so the two agree;
 * approving or rejecting reloads it. `onChange` then reloads the page's other counts.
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

  const { data: awaiting } = usePendingCompanies();

  const isInvitationSent = (row: PendingCompanyRead) => row.invitation_sent || approvedIds.has(row.user.id);
  // Approved once, but the link expired unused: approving sends a new one.
  const isLinkExpired = (row: PendingCompanyRead) => row.link_expired && !approvedIds.has(row.user.id);

  async function approve(row: PendingCompanyRead) {
    if (approvingRef.current !== null) return;
    const again = isInvitationSent(row) || isLinkExpired(row);
    approvingRef.current = row.user.id;
    setApprovingId(row.user.id);
    try {
      await approveCompany(row.user.id);
      setApprovedIds((prev) => new Set(prev).add(row.user.id));
      // Approved: it now waits on the company, so the nav badge and the home drop it.
      reloadPendingCompanies();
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
      reloadPendingCompanies();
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
    /** Companies awaiting approval (the nav badge's count); null while it loads. */
    awaiting: awaiting ?? null,
    approvingId,
    isInvitationSent,
    isLinkExpired,
    approve,
    reject,
  };
}
