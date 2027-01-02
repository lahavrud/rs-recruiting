import { useCallback, useEffect, useState } from "react";

import axios from "axios";

import { reloadJobCounts } from "@/hooks/useJobCounts";
import { getApplications } from "@/services/adminApplications";
import {
  DELETE_FAILURE_KEYS,
  deleteCandidate,
  deleteFailureKind,
  getCandidate,
  getCandidateActivity,
} from "@/services/adminCandidates";
import type { CandidateActivityEvent } from "@/types/audit";
import type { ApplicationWithDetails, CandidateAdminDetail } from "@/types/candidates";

/** A person has a handful of applications; this is a ceiling, not a page size. */
const APPLICATIONS_LIMIT = 100;
const HISTORY_PAGE = 50;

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
  const reload = useCallback(() => setAttempt((n) => n + 1), []);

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
      return { ok: true };
    } catch (err) {
      const kind = deleteFailureKind(err);
      return { ok: false, messageKey: kind === "failed" ? "admin:search.person.deleteFailed" : DELETE_FAILURE_KEYS[kind], gone: kind !== "failed" };
    }
  }, [id]);

  return { state, reload, replaced, erase };
}

/** The person's history, newest first, 50 at a time. */
export function usePersonHistory(id: number) {
  const [events, setEvents] = useState<CandidateActivityEvent[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const [isLoadingMore, setLoadingMore] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    getCandidateActivity(id, { limit: HISTORY_PAGE }, controller.signal)
      .then((page) => {
        setEvents(page.items);
        setCursor(page.next_cursor);
      })
      .catch((err: unknown) => {
        if (!axios.isCancel(err)) setError(true);
      });
    return () => controller.abort();
  }, [id]);

  const loadMore = useCallback(async () => {
    if (cursor == null) return;
    setLoadingMore(true);
    try {
      const page = await getCandidateActivity(id, { limit: HISTORY_PAGE, cursor });
      setEvents((prev) => [...(prev ?? []), ...page.items]);
      setCursor(page.next_cursor);
    } catch {
      setError(true);
    } finally {
      setLoadingMore(false);
    }
  }, [id, cursor]);

  return { events, error, hasMore: cursor != null, isLoadingMore, loadMore };
}
