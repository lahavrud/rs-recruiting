import { getPendingCompanyCount } from "@/services/adminCompanies";

import { createSharedStore } from "./sharedStore";

/**
 * How many registered companies wait for the admin's approval, shared by the
 * sidebar badge and the home status line (`sharedStore.ts`), so the two agree.
 * Approving or rejecting a company reloads it. Cleared on logout.
 */
const store = createSharedStore<number>(getPendingCompanyCount);

export const reloadPendingCompanies = store.reload;
export const resetPendingCompaniesCache = store.reset;

/** `enabled: false` reads the store without fetching (non-admin roles). */
export function usePendingCompanies(enabled = true) {
  return store.useStore(enabled);
}
