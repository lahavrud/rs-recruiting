import { useCallback, useEffect, useState } from "react";

import axios from "axios";

import { useCursorHistory } from "@/hooks/useCursorHistory";
import { reloadJobCounts } from "@/hooks/useJobCounts";
import { resetListPlaces } from "@/hooks/useListPlace";
import { getApplications } from "@/services/adminApplications";
import {
  DELETE_FAILURE_KEYS,
  deleteCandidate,
  deleteFailureKind,
  getCandidate,
  getCandidateActivity,
} from "@/services/adminCandidates";
import type { ApplicationWithDetails, CandidateAdminDetail } from "@/types/candidates";

/** A person has a handful of applications; this is a ceiling, not a page size. */
const APPLICATIONS_LIMIT = 100;

export type PersonState =
  | { kind: "loading" }
  | { kind: "missing" }
  | { kind: "failed" }
  | { kind: "ready"; person: CandidateAdminDetail; applications: ApplicationWithDetails[] };

/**
 * One person's page data: the profile and their applications (`GET /candidates/:id`, `GET
 * /applications?candidate_id=`), loaded together so the page never shows half a person. A CV
 * replaced on an application swaps in the application the server answered with.
 */
export function usePersonPage(id: number) {
  const [state, setState] = useState<PersonState>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  // A retry shows the loading state at once, so the press visibly does something and a second
  // failure is a new change (the failed heading takes focus again).
  const reload = useCallback(() => {
    setState({ kind: "loading" });
    setAttempt((n) => n + 1);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      getCandidate(id, controller.signal),
      getApplications({ candidate_id: id, limit: APPLICATIONS_LIMIT, include_deleted: true }, controller.signal),
    ])
      .then(([person, apps]) => setState({ kind: "ready", person, applications: apps.items }))
      .catch((err: unknown) => {
        if (axios.isCancel(err)) return;
        setState({ kind: axios.isAxiosError(err) && err.response?.status === 404 ? "missing" : "failed" });
      });
    return () => controller.abort();
  }, [id, attempt]);

  const replaced = useCallback((app: ApplicationWithDetails) => {
    setState((s) =>
      s.kind === "ready"
        ? {
            ...s,
            // The profile's CV moves with an application's when it was the same file.
            person: { ...s.person, resume_path: app.candidate.resume_path ?? s.person.resume_path },
            applications: s.applications.map((a) => (a.id === app.id ? app : a)),
          }
        : s,
    );
  }, []);

  /**
   * The privacy delete (scrubs the personal data, deletes the CV and the account, keeps the
   * applications). Says how it went instead of throwing: `gone` when a retry cannot succeed.
   */
  const erase = useCallback(async (): Promise<{ ok: true } | { ok: false; messageKey: string; gone: boolean }> => {
    try {
      await deleteCandidate(id);
      reloadJobCounts();
      // A kept candidates list (Back to it) would still show them as they were. This page has its
      // own delete (its failures are worded apart), so it resets too, as `erasePerson` does.
      resetListPlaces();
      return { ok: true };
    } catch (err) {
      const kind = deleteFailureKind(err);
      // Gone already (another tab, another admin): a kept list is just as stale.
      if (kind !== "failed") resetListPlaces();
      return { ok: false, messageKey: kind === "failed" ? "admin:search.person.deleteFailed" : DELETE_FAILURE_KEYS[kind], gone: kind !== "failed" };
    }
  }, [id]);

  return { state, reload, replaced, erase };
}

/** The person's history, newest first, 50 at a time (`useCursorHistory`). */
export function usePersonHistory(id: number) {
  return useCursorHistory(id, (params, signal) => getCandidateActivity(id, params, signal));
}
