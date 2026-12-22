import { useEffect, useState } from "react";

import axios from "axios";

import { getJob } from "@/services/adminJobs";
import type { JobRead } from "@/types/jobs";

const NOT_FOUND = 404;
const UNPROCESSABLE = 422;

export type JobLoadError = "notFound" | "failed";

/**
 * The job being worked on (title, place, edit form). A failed load is an error
 * state, not a blank page; a job that does not exist (deleted, or a bad id in
 * the URL) is told apart, because retrying cannot help.
 */
export function useJob(jobId: number) {
  const [job, setJob] = useState<JobRead | null>(null);
  const [error, setError] = useState<JobLoadError | null>(Number.isNaN(jobId) ? "notFound" : null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (Number.isNaN(jobId)) return;
    const ctrl = new AbortController();
    getJob(jobId, ctrl.signal)
      .then((j) => {
        setJob(j);
        setError(null);
      })
      .catch((err: unknown) => {
        if (ctrl.signal.aborted) return;
        const status = axios.isAxiosError(err) ? err.response?.status : undefined;
        setError(status === NOT_FOUND || status === UNPROCESSABLE ? "notFound" : "failed");
      });
    return () => ctrl.abort();
  }, [jobId, attempt]);

  return { job, error, setJob, reload: () => setAttempt((n) => n + 1) };
}
