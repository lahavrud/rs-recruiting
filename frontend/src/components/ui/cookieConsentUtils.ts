/** Set on <html> while the phone cookie sheet is open: its height in px. */
export const COOKIE_SHEET_VAR = "--cookie-sheet-h";

/** Below Tailwind `sm`, where the banner is a sheet across the bottom edge. */
export const PHONE_QUERY = "not all and (min-width: 40rem)";

/** Auth forms: the banner waits for the next page rather than sit over the form. */
const DEFERRED_PATHS = ["/login", "/forgot-password", "/reset-password", "/activate"];

export function isConsentDeferredPath(pathname: string): boolean {
  return DEFERRED_PATHS.includes(pathname) || pathname.startsWith("/register");
}
