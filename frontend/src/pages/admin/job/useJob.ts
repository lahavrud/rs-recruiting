import { useCallback, useEffect, useState } from "react";

import { getJob } from "@/services/adminJobs";
import type { JobAdminDetail, JobRead } from "@/types/jobs";

import { isNotFoundError } from "./loadErrors";

export type JobLoadError = "notFound" | "failed";

/**
 * The job being worked on (title, place, edit form). A failed load is an error
 * state, not a blank page; a job that does not exist (deleted, or a bad id in
 * the URL) is told apart, because retrying cannot help.
 */
export function useJob(jobId: number) {
  const [job, setJob] = useState<JobAdminDetail | null>(null);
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
        setError(isNotFoundError(err) ? "notFound" : "failed");
      });
    return () => ctrl.abort();
  }, [jobId, attempt]);

  // Edits and approval answer with a plain `JobRead`: keep what only the detail carries (the company's account and contact).
  const update = useCallback((next: JobRead) => setJob((prev) => (prev ? { ...prev, ...next } : prev)), []);

  return { job, error, setJob: update, reload: () => setAttempt((n) => n + 1) };
}
