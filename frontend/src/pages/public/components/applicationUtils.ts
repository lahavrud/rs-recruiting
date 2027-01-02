import axios from "axios";

import type { ApplyRefusal } from "@/utils/applyDraft";
import { checkPasswordComplexity } from "@/utils/passwordComplexity";
import { RESUME_MAX_FILE_SIZE_MB } from "@/utils/resume";
import { EMAIL_RE, MOBILE_RE } from "@/utils/validators";

import type { TFunction } from "i18next";

const TEXT_FIELD_MAX = 2000;

const STEP_3_FIELDS = [
  "service_concept",
  "salary_expectations",
  "strength",
  "growth_area",
] as const;

const URL_SCHEME_RE = /^[a-z][a-z0-9+.-]*:\/\//i;

/**
 * Upgrades `http://…` and scheme-less `linkedin.com/…` input to https, the
 * same way the server does (`_validate_linkedin_url_value`), so candidates
 * aren't told to retype a link we can fix ourselves (#1216). Other schemes
 * are left as typed so validation still rejects them.
 */
export function normalizeLinkedInUrl(value: string): string {
  const v = value.trim();
  if (!v) return v;
  if (/^http:\/\//i.test(v)) return `https://${v.slice("http://".length)}`;
  if (!URL_SCHEME_RE.test(v)) return `https://${v}`;
  return v;
}

/**
 * Per-field validation rules for the application wizard.
 * Returns a translated error string, or null when the value is valid.
 */
export function validateField(
  t: TFunction,
  name: string,
  value: string,
): string | null {
  if (name === "full_name") {
    if (!value.trim())
      return t("publicJobs:application.validation.fullNameRequired");
    if (value.trim().length < 2)
      return t("publicJobs:application.validation.fullNameMin");
    if (value.length > 100)
      return t("publicJobs:application.validation.fullNameMax");
  }
  if (name === "email") {
    if (!value.trim())
      return t("publicJobs:application.validation.emailRequired");
    if (value.length > 255)
      return t("publicJobs:application.validation.emailMax");
    if (!EMAIL_RE.test(value))
      return t("publicJobs:application.validation.emailInvalid");
  }
  if (name === "phone") {
    if (!value.trim())
      return t("publicJobs:application.validation.phoneRequired");
    if (!MOBILE_RE.test(value.replace(/\D/g, "")))
      return t("publicJobs:application.validation.phoneFormat");
  }
  if (name === "linkedin_url" && value.trim()) {
    let parsed: URL;
    try {
      parsed = new URL(normalizeLinkedInUrl(value));
    } catch {
      return t("publicJobs:application.validation.urlInvalid");
    }
    // Mirror the server rule (_validate_linkedin_url_value): https only, and
    // linkedin.com or a subdomain. Anything looser passes here and then fails
    // on submit (issue #1216).
    if (parsed.protocol !== "https:") {
      return t("publicJobs:application.validation.urlProtocol");
    }
    const host = parsed.hostname;
    if (host !== "linkedin.com" && !host.endsWith(".linkedin.com")) {
      return t("publicJobs:application.validation.urlLinkedin");
    }
  }
  if (
    (STEP_3_FIELDS as readonly string[]).includes(name) &&
    value.length > TEXT_FIELD_MAX
  ) {
    return t("publicJobs:application.validation.textMax");
  }
  return null;
}

/**
 * Validates the claim-account password against the shared complexity rules.
 * Returns a translated error string, or null when the password is valid.
 */
export function validateClaimPassword(t: TFunction, val: string): string | null {
  const key = checkPasswordComplexity(val);
  return key ? t(key) : null;
}

export type ClaimField = "claim_password" | "claim_password_confirm";
export interface ClaimSubmitError {
  field: ClaimField;
  message: string;
}

/**
 * Submit-time check of the claim-account fields. Complexity first, so an
 * empty or weak password points at the password field rather than at its
 * (equally empty) confirmation; a mismatch points at the confirmation.
 */
export function checkClaimPasswords(
  t: TFunction,
  password: string,
  passwordConfirm: string,
): ClaimSubmitError | null {
  const complexityError = validateClaimPassword(t, password);
  if (complexityError) return { field: "claim_password", message: complexityError };
  if (password !== passwordConfirm) {
    return {
      field: "claim_password_confirm",
      message: t("publicJobs:application.validation.passwordMismatch"),
    };
  }
  return null;
}

/** Server `invalid_fields` 422 → the same message the field's client rule shows. */
const INVALID_FIELD_MESSAGES: Record<string, string> = {
  full_name: "publicJobs:application.validation.fullNameMin",
  email: "publicJobs:application.validation.emailInvalid",
  phone: "publicJobs:application.validation.phoneFormat",
  linkedin_url: "publicJobs:application.validation.urlLinkedin",
};

/**
 * Where the login sends a candidate back to: this job's apply form. Built from
 * the numeric id only, so it is always a path on this site; the login page
 * checks any `?redirect=` again (`isSafeRedirect`) before following it.
 */
export function applyReturnPath(jobId: number): string {
  if (!Number.isSafeInteger(jobId) || jobId <= 0) return "/jobs";
  return `/jobs/${jobId}/apply`;
}

// A 409 no field can fix (defined with the draft store, which keeps it across Back).
export type { ApplyRefusal };

/** Which consent is still unticked ("both", "terms", "privacy"), or null. */
export function missingConsentOf(
  isTermsAccepted: boolean,
  isPrivacyAccepted: boolean,
): "both" | "terms" | "privacy" | null {
  if (!isTermsAccepted && !isPrivacyAccepted) return "both";
  if (!isTermsAccepted) return "terms";
  return isPrivacyAccepted ? null : "privacy";
}

/** Reads an apply 409 into an `ApplyRefusal`; null for anything else. */
export function applyRefusal(err: unknown, email: string): ApplyRefusal | null {
  if (!axios.isAxiosError(err) || err.response?.status !== 409) return null;
  const detail = err.response?.data?.detail;
  const code = detail && typeof detail === "object" ? detail.error_code : null;
  if (code === "already_applied_editable" && typeof detail.application_id === "number") {
    return { kind: "duplicate", applicationId: detail.application_id, editable: true };
  }
  if (code === "already_applied_locked") {
    return { kind: "duplicate", applicationId: null, editable: false };
  }
  if (code === "email_already_registered") {
    return { kind: "accountExists", email: email.trim() };
  }
  return null;
}

/** The apply wizard's step heading, focused on a step change. */
export const STEP_HEADING_ID = "apply-step-heading";

/**
 * A refused submit that belongs to one field: the step it lives on and the
 * message to show under it.
 */
export interface ApplyFieldError {
  step: 1 | 2 | 3;
  field: string;
  message: string;
}

/**
 * Maps a submit failure the server pins on a field (an identity field it
 * rejected, the CV, a consent, the claim password's confirmation) to that
 * field, so the wizard can show it there and move the candidate to it.
 * Returns an empty list for anything else; `describeServerError` then gives
 * the form-level message.
 */
export function applyFieldErrors(t: TFunction, err: unknown): ApplyFieldError[] {
  if (!axios.isAxiosError(err)) return [];
  const httpStatus = err.response?.status;
  const detail = err.response?.data?.detail;
  if (httpStatus === 422 && typeof detail === "object" && detail?.error_code === "invalid_fields") {
    return ((detail.fields ?? []) as string[])
      .filter((f) => INVALID_FIELD_MESSAGES[f])
      .map((f) => ({ step: 1, field: f, message: t(INVALID_FIELD_MESSAGES[f]) }));
  }
  // The address belongs to an account. A guest gets the full page (`AccountExists`)
  // before this runs; this is the fallback for anyone else, on step 1's email field.
  if (
    httpStatus === 409 &&
    typeof detail === "object" &&
    detail?.error_code === "email_already_registered"
  ) {
    return [
      { step: 1, field: "email", message: t("publicJobs:application.errors.emailAlreadyRegistered") },
    ];
  }
  const resumeKey =
    httpStatus === 413
      ? "fileTooBig"
      : detail === "unsupported_file_type"
        ? "invalidExtension"
        : detail === "resume_required"
          ? "required"
          : null;
  if (resumeKey) {
    return [
      {
        step: 2,
        field: "resume",
        message: t(`publicJobs:application.resumeErrors.${resumeKey}`, {
          maxSize: RESUME_MAX_FILE_SIZE_MB,
        }),
      },
    ];
  }
  if (httpStatus === 400 && detail === "privacy_consent_required") {
    return [{ step: 3, field: "privacy", message: t("publicJobs:application.validation.privacyRequired") }];
  }
  if (httpStatus === 400 && detail === "terms_consent_required") {
    return [{ step: 3, field: "terms", message: t("publicJobs:application.validation.termsRequired") }];
  }
  if (httpStatus === 400 && detail === "passwords_do_not_match") {
    return [
      {
        step: 3,
        field: "claim_password_confirm",
        message: t("publicJobs:application.validation.passwordMismatch"),
      },
    ];
  }
  return [];
}

/**
 * Maps a FastAPI error response to a translated Hebrew message.
 * Inspects the `detail` payload for application-specific error codes so
 * candidates see a meaningful message rather than a generic fallback.
 */
export function describeServerError(t: TFunction, err: unknown): string {
  if (!axios.isAxiosError(err)) {
    return t("publicJobs:application.errors.generic");
  }
  const httpStatus = err.response?.status;
  const detail = err.response?.data?.detail;
  if (httpStatus === 409) {
    const code = typeof detail === "object" ? detail?.error_code : null;
    // The already_applied codes are handled by the caller (the
    // already-applied screen, or the editor); this is the fallback string.
    if (code === "email_already_registered") {
      return t("publicJobs:application.errors.emailAlreadyRegistered");
    }
    return t("publicJobs:application.errors.alreadyApplied");
  }
  if (httpStatus === 404) {
    return t("publicJobs:application.errors.jobUnavailable");
  }
  if (httpStatus === 429) {
    return t("publicJobs:application.errors.tooManyAttempts");
  }
  if (httpStatus === 422) {
    const fields =
      typeof detail === "object" && detail?.error_code === "invalid_fields"
        ? (detail.fields as string[])
        : [];
    const key = INVALID_FIELD_MESSAGES[fields[0]];
    if (key) return t(key);
    return t("publicJobs:application.errors.generic");
  }
  if (httpStatus === 400) {
    if (detail === "privacy_consent_required") {
      return t("publicJobs:application.validation.privacyRequired");
    }
    if (detail === "terms_consent_required") {
      return t("publicJobs:application.validation.termsRequired");
    }
    if (detail === "passwords_do_not_match") {
      return t("publicJobs:application.validation.passwordMismatch");
    }
    return t("publicJobs:application.errors.generic");
  }
  return t("publicJobs:application.errors.generic");
}
