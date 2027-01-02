import { useCallback, useEffect, useState } from "react";

import { getJob, updateJob } from "@/services/adminJobs";
import { JobStatus } from "@/types/enums";
import type { JobAdminDetail, JobRead } from "@/types/jobs";

import { isNotFoundError } from "./loadErrors";

export type JobLoadError = "notFound" | "failed";

/**
 * The job being worked on (title, place, edit form, a closed job's republish). A failed load is an error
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

  // Edits and approval answer with a plain `JobRead`: keep what only the detail carries (the company's account and
  // contact). `closed_at` is kept only while the job stays closed; a job that has just closed has none until reloaded.
  const update = useCallback(
    (next: JobRead) =>
      setJob((prev) =>
        prev ? { ...prev, ...next, closed_at: next.status === JobStatus.CLOSED && prev.status === JobStatus.CLOSED ? prev.closed_at : null } : prev,
      ),
    [],
  );

  /**
   * A closed job back on the site (`PUT` with the status, as the edit form does; the backend
   * restarts `published_at` and clears `closed_at`). Resolves with the job the server answered,
   * for the caller to apply once its confirmation has been seen; throws when it was refused.
   */
  const republish = useCallback(() => updateJob(jobId, { status: JobStatus.PUBLISHED }), [jobId]);

  return { job, error, setJob: update, reload: () => setAttempt((n) => n + 1), republish };
}
