import { useState } from "react";

import axios from "axios";

import { replaceApplicationResume } from "@/services/adminApplications";
import type { ApplicationWithDetails } from "@/types/candidates";

const PAYLOAD_TOO_LARGE = 413;

/** i18n key (under `jobPage.cvReplace.errors`) for a refused or failed CV replace. Never the raw `detail`. */
export function replaceErrorKey(err: unknown): string {
  const status = axios.isAxiosError(err) ? err.response?.status : undefined;
  if (status === PAYLOAD_TOO_LARGE) return "tooLarge";
  if (status === 422) return "type";
  if (status === 400) return "unreadable";
  if (status === 409) return "notAllowed";
  if (status === 404) return "notFound";
  return "generic";
}

/**
 * The admin's CV replace for one application: sends the file, hands the
 * updated application to `onReplaced`, and keeps the error key for the line
 * under the action. One request at a time.
 */
export function useReplaceResume(appId: number, onReplaced: (app: ApplicationWithDetails) => void) {
  const [pending, setPending] = useState(false);
  const [errorKey, setErrorKey] = useState<string | null>(null);

  async function replace(file: File): Promise<boolean> {
    if (pending) return false;
    setPending(true);
    setErrorKey(null);
    try {
      onReplaced(await replaceApplicationResume(appId, file));
      return true;
    } catch (err) {
      setErrorKey(replaceErrorKey(err));
      return false;
    } finally {
      setPending(false);
    }
  }

  return { replace, pending, errorKey };
}
