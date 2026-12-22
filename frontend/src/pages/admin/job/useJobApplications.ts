import { useCallback, useEffect, useMemo, useState } from "react";

import { useInfiniteList } from "@/hooks/useInfiniteList";
import { getApplication, getApplications } from "@/services/adminApplications";
import type { ApplicationWithDetails } from "@/types/candidates";

import { dedupeById } from "./jobPageUtils";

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
  // The id that turned out not to exist in this job (deleted, withdrawn, or another job's).
  const [goneId, setGoneId] = useState<number | null>(null);
  const missing = linkedId != null && !isLoading && !items.some((a) => a.id === linkedId);

  useEffect(() => {
    if (!missing || linkedId == null) return;
    let alive = true;
    getApplication(linkedId)
      .then((a) => {
        if (!alive) return;
        if (a.job_id === jobId) prependItem(a);
        else setGoneId(linkedId);
      })
      // Any failure: the page would otherwise sit on a skeleton for ever. The line it shows is calm.
      .catch(() => {
        if (alive) setGoneId(linkedId);
      });
    return () => {
      alive = false;
    };
  }, [missing, linkedId, jobId, prependItem]);

  return { ...list, items, linkedGone: linkedId != null && goneId === linkedId };
}
