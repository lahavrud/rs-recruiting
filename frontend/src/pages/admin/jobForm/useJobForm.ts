import { useCallback, useEffect, useState } from "react";

import axios from "axios";

import { getActiveCompanies } from "@/services/adminCompanies";
import { createJob, deleteJob, updateJob } from "@/services/adminJobs";
import type { ActiveCompanyRead } from "@/types/companies";
import type { JobAdminCreate, JobAdminUpdate, JobRead } from "@/types/jobs";

/** The most active companies one request returns (the endpoint's page cap). */
const COMPANIES_LIMIT = 100;

export type CompaniesState =
  | { kind: "loading" }
  | { kind: "failed" }
  | { kind: "ready"; companies: ActiveCompanyRead[] };

/**
 * The companies a new job can be posted under (`GET /api/admin/companies` with an approved
 * profile), loaded each time the create form opens so a company approved a minute ago is there.
 */
export function useActiveCompanies(enabled: boolean) {
  const [state, setState] = useState<CompaniesState>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  // Each opening (or retry) starts from "loading": reset during render, not in the effect.
  const key = enabled ? attempt : -1;
  const [shownKey, setShownKey] = useState(key);
  if (key !== shownKey) {
    setShownKey(key);
    setState({ kind: "loading" });
  }

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    getActiveCompanies({ limit: COMPANIES_LIMIT }, controller.signal)
      .then((page) => setState({ kind: "ready", companies: page.items }))
      .catch((err: unknown) => {
        if (axios.isCancel(err)) return;
        setState({ kind: "failed" });
      });
    return () => controller.abort();
  }, [enabled, attempt]);

  return { state, retry };
}

/** The form's writes: create, a partial update, and delete. */
export function useJobWrites() {
  const create = useCallback(
    (body: JobAdminCreate): Promise<JobRead> => createJob(body),
    [],
  );
  const update = useCallback(
    (jobId: number, body: JobAdminUpdate): Promise<JobRead> => updateJob(jobId, body),
    [],
  );
  const remove = useCallback((jobId: number): Promise<void> => deleteJob(jobId), []);
  return { create, update, remove };
}
