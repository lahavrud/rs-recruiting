/** Set on <html> while the phone cookie sheet is open: its height in px. */
export const COOKIE_SHEET_VAR = "--cookie-sheet-h";

/** Below Tailwind `sm`, where the banner is a sheet across the bottom edge. */
export const PHONE_QUERY = "not all and (min-width: 40rem)";

/** The window event that reopens the banner on its settings (the footer's "הגדרות עוגיות"). */
export const OPEN_COOKIE_SETTINGS_EVENT = "rs:open-cookie-settings";

/**
 * Reopen the cookie banner on its settings, with the stored choice. The privacy policy (§12)
 * says the choice can be changed at any time; once the banner closed, nothing reopened it.
 */
export function openCookieSettings(): void {
  window.dispatchEvent(new Event(OPEN_COOKIE_SETTINGS_EVENT));
}

/** Auth forms: the banner waits for the next page rather than sit over the form. */
const DEFERRED_PATHS = ["/login", "/forgot-password", "/reset-password", "/activate"];

export function isConsentDeferredPath(pathname: string): boolean {
  return DEFERRED_PATHS.includes(pathname) || pathname.startsWith("/register");
}
