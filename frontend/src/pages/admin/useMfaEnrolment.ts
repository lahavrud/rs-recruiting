import { useCallback, useRef } from "react";

import { confirmMfaEnrolment, startMfaEnrolment } from "@/services/auth";
import type { MfaEnrolmentStart } from "@/types/auth";

/** The routes the page leaves for and holds (defined with the API client, which redirects to the setup). */
export { ADMIN_HOME_PATH, MFA_SETUP_PATH } from "@/services/api";

/**
 * The MFA setup page's requests. `start` sends one enrolment start per page and hands every later
 * call the same answer, even when StrictMode runs the page's effect twice: a second start would
 * replace the secret behind the first QR. `confirm` turns it on with a code and returns the
 * recovery codes.
 */
export function useMfaEnrolment() {
  const startRef = useRef<Promise<MfaEnrolmentStart> | null>(null);
  const start = useCallback(() => (startRef.current ??= startMfaEnrolment()), []);
  return { start, confirm: confirmMfaEnrolment };
}
