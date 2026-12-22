import { useCallback, useEffect, useMemo, useState } from "react";

import { useInfiniteList } from "@/hooks/useInfiniteList";
import { getApplication, getApplications } from "@/services/adminApplications";
import type { ApplicationWithDetails } from "@/types/candidates";

import { dedupeById } from "./jobPageUtils";
import { isNetworkError, isNotFoundError } from "./loadErrors";

const PAGE_SIZE = 100;

/**
 * The job's applications, oldest first, in pages of 100, each once. A
 * deep-linked candidate that is not on the loaded pages is fetched on its own
 * (in an effect, never during render) and put at the head.
 */
export function useJobApplications(jobId: number, linkedId: number | null) {
  const fetcher = useCallback(
    (cursor: string | null) =>
      getApplications({ job_id: jobId, sort: "created_at", order: "asc", limit: PAGE_SIZE, cursor }),
    [jobId],
  );
  const list = useInfiniteList<ApplicationWithDetails>(fetcher);
  const items = useMemo(() => dedupeById(list.items), [list.items]);
  const { prependItem, isLoading } = list;
  // How the deep-linked candidate's own fetch ended, for that id: it does not exist in this job
  // (deleted, withdrawn, another job's), or the fetch failed and can be retried.
  const [outcome, setOutcome] = useState<{ id: number; kind: "notFound" | "failed" | "offline" } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const missing = linkedId != null && !isLoading && !items.some((a) => a.id === linkedId);

  useEffect(() => {
    if (!missing || linkedId == null) return;
    let alive = true;
    getApplication(linkedId)
      .then((a) => {
        if (!alive) return;
        if (a.job_id === jobId) prependItem(a);
        else setOutcome({ id: linkedId, kind: "notFound" });
      })
      .catch((err: unknown) => {
        if (alive) setOutcome({ id: linkedId, kind: isNotFoundError(err) ? "notFound" : isNetworkError(err) ? "offline" : "failed" });
      });
    return () => {
      alive = false;
      // Cleared as the fetch is replaced (another candidate, a retry), so coming back shows the skeleton, not a stale line.
      setOutcome(null);
    };
  }, [missing, linkedId, jobId, prependItem, attempt]);

  const linkedOutcome = linkedId != null && outcome?.id === linkedId ? outcome.kind : null;
  return {
    ...list,
    items,
    linkedGone: linkedOutcome === "notFound",
    linkedFailed: linkedOutcome === "failed" || linkedOutcome === "offline",
    /** The failure was no answer at all, not a server error. */
    linkedOffline: linkedOutcome === "offline",
    retryLinked: () => setAttempt((n) => n + 1),
  };
}
