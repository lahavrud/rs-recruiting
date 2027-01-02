/**
 * Hands an email address from one page to the sign-in or password-reset form,
 * so it needn't be typed again, without it ever leaving this tab's memory.
 *
 * Not the URL: a query string reaches server logs and GA4's page_location.
 * Not router state either: React Router keeps it in `history.state`, and
 * GA4's history-change listener (Enhanced Measurement) pushes
 * `history.state` into `window.dataLayer` as `gtm.newHistoryState`, one GTM
 * variable away from being sent to Google (review of #1340). It would also
 * stay in session history.
 *
 * A module variable survives client-side navigation and is gone on reload,
 * which only costs the prefill. The reading page peeks during its first render
 * and clears it after mounting, so a later visit to the same form starts empty.
 */
let pendingEmail: string | null = null;

export function setAuthPrefillEmail(email: string): void {
  const trimmed = email.trim();
  pendingEmail = trimmed === "" ? null : trimmed;
}

/** The handed-over address, or "" if none. Does not clear it (see clearAuthPrefillEmail). */
export function peekAuthPrefillEmail(): string {
  return pendingEmail ?? "";
}

export function clearAuthPrefillEmail(): void {
  pendingEmail = null;
}
