import { useCallback, useEffect, useState } from "react";

import { useDebounce } from "@/hooks/useDebounce";
import { resetListPlaces } from "@/hooks/useListPlace";
import { deleteCandidate, searchCandidates } from "@/services/adminCandidates";
import type { CandidateSearchHit } from "@/types/candidates";

import { searchQuery, type SearchHint } from "./searchUtils";

/** Typing pauses this long before a search goes out. */
const DEBOUNCE_MS = 250;

export type SearchStatus = "idle" | "loading" | "ready" | "error";

interface Answer {
  key: string;
  hits: CandidateSearchHit[] | null;
}

/**
 * The person search behind the admin's search dialog: what was typed → the people found.
 * Only the latest query's answer is shown; an earlier one still in flight is aborted.
 */
export function useCandidateSearch(raw: string): {
  status: SearchStatus;
  hits: CandidateSearchHit[];
  hint: SearchHint | null;
  retry: () => void;
  forget: (id: number) => void;
} {
  const { q, hint } = searchQuery(useDebounce(raw, DEBOUNCE_MS));
  const [attempt, setAttempt] = useState(0);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const key = `${attempt}:${q}`;

  useEffect(() => {
    if (q == null) return;
    const ctrl = new AbortController();
    searchCandidates(q, ctrl.signal)
      .then((hits) => setAnswer({ key, hits }))
      .catch(() => {
        if (!ctrl.signal.aborted) setAnswer({ key, hits: null });
      });
    return () => ctrl.abort();
  }, [q, key]);

  const current = q != null && answer?.key === key ? answer : null;
  const status: SearchStatus = q == null ? "idle" : current == null ? "loading" : current.hits == null ? "error" : "ready";

  // A deleted person leaves the list at once; the backend no longer finds them either.
  const forget = useCallback(
    (id: number) => setAnswer((a) => (a?.hits ? { ...a, hits: a.hits.filter((h) => h.id !== id) } : a)),
    [],
  );

  return {
    status,
    hits: current?.hits ?? [],
    hint,
    retry: () => setAttempt((n) => n + 1),
    forget,
  };
}

/** The privacy delete: the existing tombstone endpoint (scrubs PII, deletes the CV and the account, keeps the applications). */
export async function erasePerson(id: number): Promise<"deleted" | "alreadyDeleted"> {
  try {
    await deleteCandidate(id);
  } catch (err) {
    const status = (err as { response?: { status?: number } } | null)?.response?.status;
    // 409: deleted already (another tab, another admin); 404: purged since. Either way, gone.
    if (status !== 409 && status !== 404) throw err;
    resetListPlaces();
    return "alreadyDeleted";
  }
  // A kept candidates list (Back to it, #1344) would still show them as they were. The list's own
  // row menu erases through here too; its place is saved later, at unmount, with the row updated.
  resetListPlaces();
  return "deleted";
}
