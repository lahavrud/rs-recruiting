import { useEffect, useState } from "react";

import { jobPath } from "@/components/admin/workspace/workspaceStages";
import { getApplication } from "@/services/adminApplications";

import { isNotFoundError } from "./job/loadErrors";

export type ApplicationJobPath =
  | { kind: "loading" }
  | { kind: "found"; to: string }
  | { kind: "notFound" }
  | { kind: "failed"; retry: () => void };

/**
 * Where an application lives now: its job's page with the candidate open
 * (`/admin/jobs/{job}?candidate={id}`). Only the application knows its job,
 * so it is fetched. A missing id, or one the server does not know, is
 * "notFound"; anything else (offline, 5xx) can be retried.
 */
export function useApplicationJobPath(rawId: string | undefined): ApplicationJobPath {
  const id = Number(rawId);
  const valid = Number.isInteger(id) && id > 0;
  const [result, setResult] = useState<{ id: number; attempt: number; value: ApplicationJobPath } | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!valid) return;
    const ctrl = new AbortController();
    getApplication(id, ctrl.signal)
      .then((app) => setResult({ id, attempt, value: { kind: "found", to: jobPath(app.job_id, { applicationId: app.id }) } }))
      .catch((err: unknown) => {
        if (ctrl.signal.aborted) return;
        const value: ApplicationJobPath = isNotFoundError(err)
          ? { kind: "notFound" }
          : { kind: "failed", retry: () => setAttempt((n) => n + 1) };
        setResult({ id, attempt, value });
      });
    return () => ctrl.abort();
  }, [id, valid, attempt]);

  if (!valid) return { kind: "notFound" };
  // An answer for another id, or for the attempt before a retry, is not this one's.
  if (result == null || result.id !== id || result.attempt !== attempt) return { kind: "loading" };
  return result.value;
}
