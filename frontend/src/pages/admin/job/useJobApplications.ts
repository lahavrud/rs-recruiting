import { useCallback, useEffect, useMemo, useRef } from "react";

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
  const asked = useRef<number | null>(null);
  const missing = linkedId != null && !isLoading && !items.some((a) => a.id === linkedId);

  useEffect(() => {
    if (!missing || linkedId == null || asked.current === linkedId) return;
    asked.current = linkedId;
    let alive = true;
    getApplication(linkedId)
      .then((a) => {
        if (alive && a.job_id === jobId) prependItem(a);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [missing, linkedId, jobId, prependItem]);

  return { ...list, items };
}
