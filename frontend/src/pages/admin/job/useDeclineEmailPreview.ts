import { useCallback, useEffect, useState } from "react";

import axios from "axios";

import { getDeclineEmailPreview } from "@/services/adminApplications";
import type { DeclineEmailPreview } from "@/types/candidates";

export type DeclinePreviewState =
  | { kind: "loading" }
  | { kind: "ready"; preview: DeclineEmailPreview }
  | { kind: "failed" };

/**
 * The decline email this application would get, fetched while the decline step is open (the
 * server renders the real template, so the preview is the email). A failure only hides the
 * preview: the decline itself does not depend on it.
 */
export function useDeclineEmailPreview(appId: number, open: boolean) {
  const [state, setState] = useState<DeclinePreviewState>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    getDeclineEmailPreview(appId, controller.signal)
      .then((preview) => setState({ kind: "ready", preview }))
      .catch((err: unknown) => {
        if (!axios.isCancel(err)) setState({ kind: "failed" });
      });
    return () => {
      controller.abort();
      setState({ kind: "loading" });
    };
  }, [appId, open, attempt]);

  const retry = useCallback(() => {
    setState({ kind: "loading" });
    setAttempt((n) => n + 1);
  }, []);

  return { state, retry };
}
