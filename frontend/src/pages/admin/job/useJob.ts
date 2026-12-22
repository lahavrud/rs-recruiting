import { useEffect, useState } from "react";

import { getJob } from "@/services/adminJobs";
import type { JobRead } from "@/types/jobs";

/** The job being worked on (title, place, edit form). A failed load is an error state, not a blank page. */
export function useJob(jobId: number) {
  const [job, setJob] = useState<JobRead | null>(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const ctrl = new AbortController();
    getJob(jobId, ctrl.signal)
      .then((j) => {
        setJob(j);
        setError(false);
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setError(true);
      });
    return () => ctrl.abort();
  }, [jobId, attempt]);

  return { job, error, setJob, reload: () => setAttempt((n) => n + 1) };
}
