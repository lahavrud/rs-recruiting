import axios from "axios";

import { validationErrorFields } from "@/utils/apiError";

import type { TFunction } from "i18next";

// The company-profile fields whose server-side rules can refuse a value the
// form let through, with the message the form's own rule shows.
const SERVER_FIELD_MESSAGES: Record<string, string> = {
  company_id: "admin:companies.validation.companyId",
  contact_email: "admin:companies.validation.email",
  contact_mobile_phone: "admin:companies.validation.mobile",
  // The form doesn't check these, so a profile saved before the server's 2-letter
  // minimum (or edited elsewhere) is refused here; the error belongs under the field.
  contact_first_name: "admin:companies.validation.contactFirstName",
  contact_last_name: "admin:companies.validation.contactLastName",
};

/**
 * The field errors a failed company create/save pins on the form: 409 means
 * the contact email already belongs to another account (an edit renames the
 * attached user's login), a 422 names the fields its validation refused.
 * Empty when the failure belongs to no field: the create dialog then says so in a line under
 * the form.
 */
export function companyServerFieldErrors(t: TFunction, err: unknown): Record<string, string> {
  const errors: Record<string, string> = {};
  if (axios.isAxiosError(err) && err.response?.status === 409) {
    errors.contact_email = t("admin:companies.errors.emailExists");
  }
  for (const field of validationErrorFields(err)) {
    const key = SERVER_FIELD_MESSAGES[field];
    if (key) errors[field] = t(key);
  }
  return errors;
}
