import { useCallback, useState } from "react";

import { useFetch } from "@/hooks/useFetch";
import { getMyAdminProfile, updateMyAdminProfile } from "@/services/adminProfile";
import { changeMyPassword, getMfaStatus, regenerateRecoveryCodes } from "@/services/auth";
import type { AdminProfile, AdminProfileUpdate, ChangePasswordRequest } from "@/types/auth";

/**
 * The settings page's data, one hook per card (the cards themselves don't call services).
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

/** Change the password; rejects with the API error for the card to name. */
export function usePasswordChange() {
  return useCallback((body: ChangePasswordRequest) => changeMyPassword(body), []);
}

/** Unused recovery codes (a hint: null until known, or when it fails) and a fresh set. */
export function useMfaRecovery() {
  const { data, loading } = useFetch(getMfaStatus, []);
  return {
    remaining: data ? data.recovery_codes_remaining : null,
    loading,
    regenerate: useCallback(async (code: string) => (await regenerateRecoveryCodes(code)).recovery_codes, []),
  };
}
