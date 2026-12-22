import { useCallback, useEffect, useState } from "react";

import { getJobApplicationCounts } from "@/services/adminJobs";
import type { JobApplicationCounts } from "@/types/jobs";

// The last answer survives the page unmounting, so coming back to the home
// from a job shows the previous numbers at once and they roll to the fresh
// ones when the request lands, instead of flashing a skeleton.
let cached: JobApplicationCounts[] | null = null;

/** Forget the cached answer (tests, logout). */
export function resetJobCountsCache(): void {
  cached = null;
}

interface State {
  data: JobApplicationCounts[] | null;
  error: unknown;
}

/** Job counts, stale-while-revalidate. `reload` refetches without blanking the list. */
export function useJobCounts() {
  const [state, setState] = useState<State>({ data: cached, error: null });
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let alive = true;
    getJobApplicationCounts()
      .then((data) => {
        cached = data;
        if (alive) setState({ data, error: null });
      })
      .catch((error: unknown) => {
        if (alive) setState((s) => ({ ...s, error }));
      });
    return () => {
      alive = false;
    };
  }, [tick]);

  const reload = useCallback(() => setTick((n) => n + 1), []);
  const loading = state.data == null && state.error == null;
  return { data: state.data, loading, error: state.data ? null : state.error, reload };
}
