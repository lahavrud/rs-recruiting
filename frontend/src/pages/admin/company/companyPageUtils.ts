import axios from "axios";

import type { CompanyProfileAdminUpdate, CompanyProfileRead } from "@/types/auth";
import type { CompanyAccountState, CompanyPageJob } from "@/types/companies";
import { JobStatus } from "@/types/enums";

import type { TFunction } from "i18next";

/** The business details the page edits in place, as the form holds them (all strings). */
export type CompanyDetails = Required<{
  [K in keyof CompanyProfileAdminUpdate]-?: string;
}>;

export const DETAIL_FIELDS = [
  "name",
  "company_id",
  "address",
  "contact_first_name",
  "contact_last_name",
  "contact_email",
  "contact_mobile_phone",
  "contact_landline_phone",
] as const satisfies readonly (keyof CompanyDetails)[];

export function detailsOf(p: CompanyProfileRead): CompanyDetails {
  return {
    name: p.name,
    company_id: p.company_id ?? "",
    address: p.address ?? "",
    contact_first_name: p.contact_first_name ?? "",
    contact_last_name: p.contact_last_name ?? "",
    contact_email: p.contact_email ?? "",
    contact_mobile_phone: p.contact_mobile_phone ?? "",
    contact_landline_phone: p.contact_landline_phone ?? "",
  };
}

/**
 * Only the fields that changed, trimmed; the landline is the one field that can be cleared
 * (sent as null). Empty when nothing changed, so the save stays off.
 */
export function detailsUpdate(
  saved: CompanyDetails,
  form: CompanyDetails,
): CompanyProfileAdminUpdate {
  const update: CompanyProfileAdminUpdate = {};
  for (const key of DETAIL_FIELDS) {
    const value = form[key].trim();
    if (value === saved[key].trim()) continue;
    if (key === "contact_landline_phone") update.contact_landline_phone = value || null;
    else update[key] = value;
  }
  return update;
}

// The fields with a message of their own when the server refuses what the form let through; any
// other field gets the generic "invalid" one.
const SERVER_FIELD_MESSAGES: Partial<Record<keyof CompanyDetails, string>> = {
  company_id: "admin:companies.validation.companyId",
  contact_email: "admin:companies.validation.email",
  contact_mobile_phone: "admin:companies.validation.mobile",
};

/**
 * The field errors a refused save pins on the form: 409 is a contact email that already signs
 * another account in (the company's login follows its contact email), a 422 names the fields its
 * validation refused. Empty when the failure belongs to no field; the page then toasts.
 */
export function saveFieldErrors(t: TFunction, err: unknown): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!axios.isAxiosError(err)) return errors;
  if (err.response?.status === 409)
    errors.contact_email = t("admin:companyPage.details.emailTaken");
  const detail: unknown =
    err.response?.status === 422 ? err.response.data?.detail : null;
  if (Array.isArray(detail)) {
    for (const item of detail) {
      const loc: unknown = item?.loc;
      const field = Array.isArray(loc) ? loc[loc.length - 1] : null;
      if (typeof field !== "string" || !(DETAIL_FIELDS as readonly string[]).includes(field))
        continue;
      // A refusal the form didn't foresee still lands under its field, never as raw backend text.
      errors[field] = t(
        SERVER_FIELD_MESSAGES[field as keyof CompanyDetails] ??
          "admin:companyPage.details.invalid",
      );
    }
  }
  return errors;
}

/** Open jobs first (published, then waiting for approval), then closed; newest first within each. */
const STATUS_ORDER: Record<string, number> = {
  [JobStatus.PUBLISHED]: 0,
  [JobStatus.PENDING_APPROVAL]: 1,
  [JobStatus.CLOSED]: 2,
};

export function orderJobs(jobs: CompanyPageJob[]): CompanyPageJob[] {
  return [...jobs].sort(
    (a, b) =>
      (STATUS_ORDER[a.status] ?? 3) - (STATUS_ORDER[b.status] ?? 3) ||
      b.created_at.localeCompare(a.created_at),
  );
}

/** The account states that wait on the admin: approve (or send a new link) and reject. */
export function awaitsAdmin(account: CompanyAccountState): boolean {
  return account === "awaiting_approval" || account === "link_expired";
}

/**
 * The typed confirmation matches the company's name: spaces at the ends and runs of spaces inside
 * don't count, letters must match as written (Hebrew has no case).
 */
export function nameMatches(typed: string, name: string): boolean {
  const norm = (s: string) => s.trim().replace(/\s+/g, " ");
  return norm(typed) !== "" && norm(typed) === norm(name);
}

/** The company's contact person, or "" when the profile has none. */
export function contactName(p: CompanyProfileRead): string {
  return [p.contact_first_name, p.contact_last_name].filter(Boolean).join(" ").trim();
}
