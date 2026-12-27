import { useCallback, useEffect, useState } from "react";

import axios from "axios";
import { flushSync } from "react-dom";

import { reloadJobCounts } from "@/hooks/useJobCounts";
import { reloadPendingCompanies } from "@/hooks/usePendingCompanies";
import {
  approveCompany,
  deleteCompany,
  deleteOrphanCompany,
  getCompanyPage,
  rejectCompany,
  updateCompanyProfile,
} from "@/services/adminCompanies";
import type { CompanyProfileAdminUpdate, CompanyProfileRead } from "@/types/auth";
import type { AdminCompanyPage } from "@/types/companies";

export type CompanyPageState =
  | { kind: "loading" }
  | { kind: "missing" }
  | { kind: "failed" }
  | { kind: "ready"; page: AdminCompanyPage };

/**
 * The company page's data (`GET .../companies/profile/{id}/page`) and its actions. Approve,
 * reject and delete reload the pending-companies badge and the job counts, as the companies
 * list's do; approve reloads the page (its account state moves on), a save swaps in the profile
 * the server returned.
 */
export function useCompanyPage(profileId: number) {
  const [state, setState] = useState<CompanyPageState>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  const reload = useCallback(() => setAttempt((n) => n + 1), []);

  useEffect(() => {
    const controller = new AbortController();
    getCompanyPage(profileId, controller.signal)
      .then((page) => setState({ kind: "ready", page }))
      .catch((err: unknown) => {
        if (axios.isCancel(err)) return;
        const missing = axios.isAxiosError(err) && err.response?.status === 404;
        setState({ kind: missing ? "missing" : "failed" });
      });
    return () => controller.abort();
  }, [profileId, attempt]);

  const page = state.kind === "ready" ? state.page : null;
  const userId = page?.profile.user_id ?? null;

  const save = useCallback(
    async (update: CompanyProfileAdminUpdate): Promise<CompanyProfileRead> => {
      const profile = await updateCompanyProfile(profileId, update);
      setState((s) =>
        s.kind === "ready" ? { kind: "ready", page: { ...s.page, profile } } : s,
      );
      return profile;
    },
    [profileId],
  );

  const approve = useCallback(async () => {
    if (userId == null) return;
    await approveCompany(userId);
    reloadPendingCompanies();
    // Resolves only once the moved-on page is in, so the caller's buttons stay pending until
    // then (a press in between would send a second link and kill the first).
    try {
      const fresh = await getCompanyPage(profileId);
      // Flushed, so the status line already reads the new state when the caller focuses it.
      flushSync(() => setState({ kind: "ready", page: fresh }));
    } catch {
      // The approval went through; only the reload failed. Show the account as invited (the buttons
      // stay gone, so no second link) and retry the reload.
      flushSync(() =>
        setState((s) =>
          s.kind === "ready" ? { kind: "ready", page: { ...s.page, account: "invited" } } : s,
        ),
      );
      reload();
    }
  }, [userId, profileId, reload]);

  /** Rejecting deletes the registration (and emails the company): the page has nothing left. */
  const reject = useCallback(async () => {
    if (userId == null) return;
    await rejectCompany(userId);
    reloadPendingCompanies();
  }, [userId]);

  /** The company with an account goes through its user (the DB cascades); one without, by profile. */
  const remove = useCallback(async () => {
    if (userId != null) await deleteCompany(userId);
    else await deleteOrphanCompany(profileId);
    reloadPendingCompanies();
    reloadJobCounts();
  }, [userId, profileId]);

  return { state, reload, save, approve, reject, remove };
}
