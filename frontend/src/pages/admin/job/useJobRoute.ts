import { useCallback } from "react";

import { useLocation, useNavigate, useSearchParams } from "react-router-dom";

import type { JobStageKey } from "@/components/admin/workspace/workspaceStages";

import { stageFromParam } from "./jobStages";

/**
 * The admin's place on the job page, kept in the URL: `?stage=<key>&candidate=<id>`.
 * A reload keeps it, and on a phone opening a candidate is a history entry, so
 * the system Back gesture returns to the stages. Moving on by itself (after an
 * action, or the first candidate being chosen for you) replaces the entry.
 * Entries we pushed are marked in `location.state`, so "back" never leaves the
 * job after the system Back already popped one.
 */
const OWN_ENTRY = { jobPush: true };
export function useJobRoute() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const isOwnEntry = (location.state as typeof OWN_ENTRY | null)?.jobPush === true;

  const stage = stageFromParam(params.get("stage"));
  const candidate = Number(params.get("candidate")) || null;

  const select = useCallback(
    (id: number | null, nextStage: JobStageKey, opts: { push?: boolean } = {}) => {
      const next = new URLSearchParams();
      next.set("stage", nextStage);
      if (id != null) next.set("candidate", String(id));
      // A replaced entry stays ours if it was.
      setParams(next, { replace: !opts.push, state: opts.push || isOwnEntry ? OWN_ENTRY : null });
    },
    [setParams, isOwnEntry],
  );

  /** Leave the candidate for the stages: undo our own history entry when there is one. */
  const back = useCallback(
    (currentStage: JobStageKey) => {
      if (isOwnEntry) navigate(-1);
      else select(null, currentStage);
    },
    [navigate, select, isOwnEntry],
  );

  return { stage, candidate, select, back };
}
