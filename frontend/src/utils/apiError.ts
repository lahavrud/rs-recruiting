import axios from "axios";

// Gateway / service-unavailable statuses (HTTP codes, not tunables).
const SERVICE_UNAVAILABLE_STATUSES: ReadonlySet<number> = new Set([502, 503, 504]); // eslint-disable-line no-magic-numbers

/**
 * Maps an axios error to a i18n translation key.
 *
 * `overrides` lets call sites supply context-specific keys for particular
 * status codes (e.g. { 409: "admin:candidates.errors.duplicateEmail" }).
 * Falls through to shared common.errors.* keys for well-known statuses
 * (including 502/503/504 → serviceUnavailable), and to common.genericError
 * for everything else.
 *
 * Returns the key only — pass it to t() at the call site.
 */
export function apiErrorKey(
  error: unknown,
  overrides: Partial<Record<number, string>> = {},
): string {
  if (axios.isAxiosError(error)) {
    const status = error.response?.status;
    if (status !== undefined && status in overrides) return overrides[status]!;
    if (status === 429) return "common:errors.tooManyRequests";
    if (status === 403) return "common:errors.forbidden";
    if (status === 404) return "common:errors.notFound";
    if (status === 409) return "common:errors.conflict";
    // Gateway / service-unavailable: the backend is down or overloaded, not
    // the user's fault (CloudFront returned these during the 2026-11-19..29
    // web-task stall). A plain 500 is a bug, so it stays genericError.
    if (status !== undefined && SERVICE_UNAVAILABLE_STATUSES.has(status)) {
      return "common:errors.serviceUnavailable";
    }
  }
  return "common:genericError";
}

/**
 * The request fields a FastAPI validation 422 names (the last part of each
 * `loc`, e.g. `["body", "password"]` → `"password"`), so a form can put the
 * failure under the field it belongs to. Empty for any other error, or a
 * 422 whose `detail` is a plain string.
 */
export function validationErrorFields(error: unknown): string[] {
  if (!axios.isAxiosError(error) || error.response?.status !== 422) return [];
  const detail: unknown = error.response.data?.detail;
  if (!Array.isArray(detail)) return [];
  const fields = detail
    .map((item: { loc?: unknown }) => (Array.isArray(item?.loc) ? item.loc.at(-1) : undefined))
    .filter((f): f is string => typeof f === "string");
  return [...new Set(fields)];
}
