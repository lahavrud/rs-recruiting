import { useCallback, useRef } from "react";

import { useNavigate, useSearchParams } from "react-router-dom";

import { stageFromParam, type JobStageKey } from "./jobStages";

/**
 * The admin's place on the job page, kept in the URL: `?stage=<key>&candidate=<id>`.
 * A reload keeps it, and on a phone opening a candidate is a history entry, so
 * the system Back gesture returns to the stages. Moving on by itself (after an
 * action, or the first candidate being chosen for you) replaces the entry.
 */
export function useJobRoute() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const pushed = useRef(0);

  const stage = stageFromParam(params.get("stage"));
  const candidate = Number(params.get("candidate")) || null;

  const select = useCallback(
    (id: number | null, nextStage: JobStageKey, opts: { push?: boolean } = {}) => {
      const next = new URLSearchParams();
      next.set("stage", nextStage);
      if (id != null) next.set("candidate", String(id));
      if (opts.push) pushed.current += 1;
      setParams(next, { replace: !opts.push });
    },
    [setParams],
  );

  /** Leave the candidate for the stages: undo our own history entry when there is one. */
  const back = useCallback(
    (currentStage: JobStageKey) => {
      if (pushed.current > 0) {
        pushed.current -= 1;
        navigate(-1);
      } else {
        select(null, currentStage);
      }
    },
    [navigate, select],
  );

  return { stage, candidate, select, back };
}
