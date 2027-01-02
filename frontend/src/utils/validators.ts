import type { TFunction } from "i18next";

// ── URL sanitization ─────────────────────────────────────────────────────────

/**
 * Returns the URL only if it uses https: and a linkedin.com hostname.
 * Falls back to undefined for any other value, preventing javascript: XSS.
 */
export function sanitizeLinkedInUrl(
  url: string | null | undefined,
): string | undefined {
  if (!url) return undefined;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" || !parsed.hostname.endsWith("linkedin.com")) {
      return undefined;
    }
    return url;
  } catch {
    return undefined;
  }
}

// ── Regex patterns ──────────────────────────────────────────────────────────

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Strict Israeli mobile: 05X followed by 7 digits */
export const MOBILE_RE = /^05[0-9]\d{7}$/;

/** 9-digit Israeli company registration number */
export const COMPANY_ID_RE = /^\d{9}$/;

// ── Field-order constants for focusFirstError ────────────────────────────────

/** Visual top-to-bottom order of the admin company-profile form. */
export const COMPANY_PROFILE_FIELD_ORDER = [
  "name",
  "company_id",
  "address",
  "contact_email",
  "contact_first_name",
  "contact_last_name",
  "contact_mobile_phone",
] as const;

// ── Company profile ─────────────────────────────────────────────────────────

const CONTACT_NAME_MIN = 2;

export interface CompanyProfileValidatable {
  name?: string;
  company_id?: string;
  address?: string;
  contact_email?: string;
  contact_first_name?: string;
  contact_last_name?: string;
  contact_mobile_phone?: string;
  contact_landline_phone?: string | null;
}

/**
 * Validates the admin company-profile form. Returns a field→message map
 * (empty if valid). Used by both the create and edit dialogs.
 */
export function validateCompanyProfile(
  form: CompanyProfileValidatable,
  t: TFunction,
): Record<string, string> {
  const e: Record<string, string> = {};
  if (!form.name?.trim()) e.name = t("common:validation.required");
  if (!form.company_id?.trim()) e.company_id = t("common:validation.required");
  else if (!COMPANY_ID_RE.test(form.company_id))
    e.company_id = t("admin:companies.validation.companyId");
  if (!form.address?.trim()) e.address = t("common:validation.required");
  if (!form.contact_email?.trim()) e.contact_email = t("common:validation.required");
  else if (!EMAIL_RE.test(form.contact_email))
    e.contact_email = t("admin:companies.validation.email");
  // The backend takes a contact name of at least two letters (its schema's min_length).
  if (!form.contact_first_name?.trim())
    e.contact_first_name = t("common:validation.required");
  else if (form.contact_first_name.trim().length < CONTACT_NAME_MIN)
    e.contact_first_name = t("admin:companies.validation.nameMin");
  if (!form.contact_last_name?.trim())
    e.contact_last_name = t("common:validation.required");
  else if (form.contact_last_name.trim().length < CONTACT_NAME_MIN)
    e.contact_last_name = t("admin:companies.validation.nameMin");
  if (!form.contact_mobile_phone?.trim())
    e.contact_mobile_phone = t("common:validation.required");
  else if (!MOBILE_RE.test(form.contact_mobile_phone))
    e.contact_mobile_phone = t("admin:companies.validation.mobile");
  return e;
}

/**
 * A post-login redirect must stay on this site. Starting with "/" isn't enough:
 * "//host", "/\\host" and "/<tab>/host" all resolve to another origin, so the
 * value is resolved the way the browser will and must keep this origin.
 */
export function isSafeRedirect(value: string | null | undefined): value is string {
  if (!value || !value.startsWith("/")) return false;
  try {
    return new URL(value, window.location.origin).origin === window.location.origin;
  } catch {
    return false;
  }
}
