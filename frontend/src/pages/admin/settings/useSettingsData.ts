import { useCallback, useState } from "react";

import { useFetch } from "@/hooks/useFetch";
import { getMyAdminProfile, updateMyAdminProfile } from "@/services/adminProfile";
import { changeMyPassword, getMfaStatus, regenerateRecoveryCodes } from "@/services/auth";
import type { AdminProfile, AdminProfileUpdate, ChangePasswordRequest } from "@/types/auth";

/**
 * The settings page's data, one hook per setting (the components themselves don't call services).
 */

/** The admin's details: loaded once, replaced by what a save returns. */
export function useAdminProfile() {
  const { data, loading, error, reload } = useFetch(getMyAdminProfile, []);
  const [saved, setSaved] = useState<AdminProfile | null>(null);
  const save = useCallback(async (update: AdminProfileUpdate) => {
    const next = await updateMyAdminProfile(update);
    setSaved(next);
    return next;
  }, []);
  return { profile: saved ?? data, loading, error, reload, save };
}

/** Change the password; rejects with the API error for the row to name. */
export function usePasswordChange() {
  return useCallback((body: ChangePasswordRequest) => changeMyPassword(body), []);
}

/** Whether MFA is on and how many recovery codes are unused (hints: null until known, or when it fails). */
export function useMfaStatus() {
  const { data, loading } = useFetch(getMfaStatus, []);
  return {
    enabled: data ? data.enabled : null,
    remaining: data ? data.recovery_codes_remaining : null,
    loading,
  };
}

/** A fresh set of recovery codes for a current authenticator code. */
export function useRegenerateRecoveryCodes() {
  return useCallback(async (code: string) => (await regenerateRecoveryCodes(code)).recovery_codes, []);
}
