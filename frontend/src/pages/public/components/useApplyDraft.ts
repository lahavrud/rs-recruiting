import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { useLocation, useNavigationType } from "react-router-dom";

import {
  clearApplyDraft,
  keepApplyDraft,
  peekApplyDraft,
  type ApplyDraft,
} from "@/utils/applyDraft";

interface Session {
  /** The signed-in user's address, or null for a guest. */
  email: string | null;
  isCandidate: boolean;
}

/**
 * What the apply form restores (utils/applyDraft), decided once on mount and
 * before the form's own state, which starts from it. Null: start empty.
 */
export function useRestoredApplyDraft(
  jobId: number,
  session: Session,
): ApplyDraft | null {
  const location = useLocation();
  const navigationType = useNavigationType();
  const [restored] = useState(() =>
    peekApplyDraft(jobId, {
      entryKey: location.key,
      isHistoryMove: navigationType === "POP",
      session: session.email,
      isCandidate: session.isCandidate,
    }),
  );
  return restored;
}

/** Something worth keeping: a refusal, a CV, a later step or any typed text. */
function hasEntered(state: ApplyDraft): boolean {
  return (
    state.refusal !== null ||
    state.resumeFile !== null ||
    state.step > 1 ||
    Object.values(state.form).some((value) => value.trim() !== "")
  );
}

/**
 * Takes the job's draft when the form mounts (read once, so a later visit
 * starts empty), and keeps the form as it is left when it unmounts, against
 * this history entry, so Back (or Forward) to it brings it back. Nothing is
 * kept once the application was sent (`isSent`), or when nothing was entered.
 * The claim password is never part of it.
 */
export function useKeepApplyDraft(
  jobId: number,
  sessionEmail: string | null,
  isSent: boolean,
  state: ApplyDraft,
): void {
  const location = useLocation();
  const current = isSent || !hasEntered(state) ? null : state;
  const latest = useRef({ current, entryKey: location.key, owner: sessionEmail });
  useLayoutEffect(() => {
    latest.current = { current, entryKey: location.key, owner: sessionEmail };
  });

  useEffect(() => {
    clearApplyDraft(jobId);
    return () => {
      const { current: draft, entryKey, owner } = latest.current;
      if (draft) keepApplyDraft(jobId, draft, { entryKey, owner });
      else clearApplyDraft(jobId);
    };
  }, [jobId]);
}
