import { useCallback, useState } from "react";

import { useTranslation } from "react-i18next";

import { useInfiniteList, type CursorPage } from "@/hooks/useInfiniteList";
import { useToast } from "@/hooks/useToast";
import { createInvite, deleteInvite, getInvites, resendInvite, revokeInvite } from "@/services/adminInvites";
import { InviteTokenStatus } from "@/types/enums";
import type { InviteTokenCreate, InviteTokenRead } from "@/types/invites";

/**
 * The invites the admin sent, newest first, with their actions: send a new one (it goes on top
 * of the list; a refusal is the caller's to show), send again (a pending one) or
 * reactivate (an expired or revoked one; never a used one), revoke a pending one, delete any.
 * Loaded with the page, though shown collapsed: opening the section then grows straight to its
 * rows, not to a skeleton that jumps when they arrive.
 */
export function useInvites(onChange: () => void) {
  const { t } = useTranslation("admin");
  const toast = useToast();
  const fetcher = useCallback(
    (cursor: string | null): Promise<CursorPage<InviteTokenRead>> => getInvites({ cursor }),
    [],
  );
  const list = useInfiniteList<InviteTokenRead>(fetcher);
  const [resendingId, setResendingId] = useState<number | null>(null);

  async function create(body: InviteTokenCreate): Promise<InviteTokenRead> {
    const created = await createInvite(body);
    list.prependItem(created);
    onChange();
    return created;
  }

  async function resend(invite: InviteTokenRead) {
    if (resendingId !== null) return;
    setResendingId(invite.id);
    const wasPending = invite.status === InviteTokenStatus.PENDING;
    try {
      await resendInvite(invite.id);
      toast.success(t(wasPending ? "admin:companies.resentToast" : "admin:companies.reactivatedToast"));
      // A new link and expiry, and a revoked or expired one is pending again.
      list.reload();
      onChange();
    } catch {
      toast.error(t("admin:companies.inviteList.resendError"));
    } finally {
      setResendingId(null);
    }
  }

  async function revoke(invite: InviteTokenRead): Promise<boolean> {
    try {
      await revokeInvite(invite.id);
      list.updateItem((i) => i.id === invite.id, { ...invite, status: InviteTokenStatus.REVOKED });
      toast.success(t("admin:companies.revokedToast"));
      onChange();
      return true;
    } catch {
      toast.error(t("admin:companies.inviteList.revokeError"));
      return false;
    }
  }

  async function remove(invite: InviteTokenRead): Promise<boolean> {
    try {
      await deleteInvite(invite.id);
      list.removeItem((i) => i.id === invite.id);
      toast.success(t("admin:companies.inviteDeletedToast"));
      onChange();
      return true;
    } catch {
      toast.error(t("admin:companies.inviteList.deleteError"));
      return false;
    }
  }

  return {
    invites: list.items,
    isLoading: list.isLoading,
    error: list.error,
    reload: list.reload,
    // Not named *Ref: the hooks lint would then read every field of this object as a ref.
    loadMoreAt: list.sentinelRef,
    isFetchingMore: list.isFetchingMore,
    create,
    resendingId,
    resend,
    revoke,
    remove,
  };
}
