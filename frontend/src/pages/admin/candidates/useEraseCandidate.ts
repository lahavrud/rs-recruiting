import { useState } from "react";

import { useTranslation } from "react-i18next";

import { useToast } from "@/hooks/useToast";

import { erasePerson } from "../search/useCandidateSearch";

/**
 * The privacy delete from a row: the existing tombstone endpoint (scrubs personal data, deletes
 * the CV and the account, keeps the applications, sends no email). `onErased` runs once the
 * person is gone, so the list can drop or update the row; the dialog stays pending until it ends,
 * so it never closes on the old row.
 */
export function useEraseCandidate(onErased: (id: number) => void | Promise<void>) {
  const { t } = useTranslation("admin");
  const toast = useToast();
  const [isPending, setPending] = useState(false);

  async function erase(id: number): Promise<boolean> {
    setPending(true);
    try {
      const outcome = await erasePerson(id);
      toast.success(t(outcome === "deleted" ? "admin:search.person.deleted" : "admin:search.person.alreadyDeleted"));
      await onErased(id);
      return true;
    } catch {
      toast.error(t("admin:search.person.deleteFailed"));
      return false;
    } finally {
      setPending(false);
    }
  }

  return { erase, isPending };
}
