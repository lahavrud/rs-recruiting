import { apiErrorInfo, retryAfterMinutes } from "@/utils/mfa";

/** At or below this many unused codes, nudge the admin to issue a new set. */
export const LOW_CODES = 3;

/** An i18n key (namespace included) and the count it may need. */
export interface RecoveryError {
  key: string;
  count?: number;
}

/** The regenerate call's failure as the Hebrew message to show; never the backend's own text. */
export function recoveryError(err: unknown): RecoveryError {
  const { status, detail } = apiErrorInfo(err);
  const minutes = retryAfterMinutes(err);
  if (status === 401 && detail === "invalid_mfa_code") return { key: "admin:mfa.recovery.invalidCode" };
  if (status === 429 && detail === "mfa_locked" && minutes) {
    return { key: "admin:mfa.recovery.lockedFor", count: minutes };
  }
  if (status === 429) return { key: "admin:mfa.recovery.tooManyAttempts" };
  return { key: "admin:mfa.recovery.error" };
}

export function isLowCodes(remaining: number | null): boolean {
  return remaining !== null && remaining <= LOW_CODES;
}
