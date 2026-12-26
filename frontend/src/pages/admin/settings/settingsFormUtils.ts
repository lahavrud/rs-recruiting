import type { AdminProfile, AdminProfileUpdate } from "@/types/auth";
import { TOTP_LENGTH } from "@/utils/mfa";
import { checkPasswordComplexity } from "@/utils/passwordComplexity";
import { MOBILE_RE } from "@/utils/validators";


/** Mirrors the backend's minimum for a name (schemas/admin_profile.py). */
const NAME_MIN = 2;

/** What changed against the stored profile: only those fields are sent (blank clears one). */
export function profileUpdate(profile: AdminProfile, name: string, phone: string): AdminProfileUpdate {
  const update: AdminProfileUpdate = {};
  const nextName = name.trim() || null;
  const nextPhone = phone.trim() || null;
  if (nextName !== profile.full_name) update.full_name = nextName;
  if (nextPhone !== profile.phone) update.phone = nextPhone;
  return update;
}

/** i18n keys of the profile fields that would be refused, if any. */
export function profileErrors(name: string, phone: string): { name?: string; phone?: string } {
  const errors: { name?: string; phone?: string } = {};
  const trimmed = name.trim();
  if (trimmed && trimmed.length < NAME_MIN) errors.name = "admin:settings.profile.errors.nameShort";
  // Spaces, dashes and brackets are fine, as on the backend; the digits must be an Israeli mobile.
  const digits = phone.replace(/[\s()-]/g, "");
  if (digits && !MOBILE_RE.test(digits)) errors.phone = "admin:settings.profile.errors.phone";
  return errors;
}

export interface PasswordFields {
  current: string;
  next: string;
  confirm: string;
  code: string;
}

/** i18n keys of the password form's problems, checked before anything is sent. */
export function passwordErrors(f: PasswordFields): Partial<Record<keyof PasswordFields, string>> {
  const errors: Partial<Record<keyof PasswordFields, string>> = {};
  // The server would refuse it too, but as a generic error, and the try would count against the hourly limit.
  if (!f.current) errors.current = "admin:settings.password.errors.currentRequired";
  const weak = checkPasswordComplexity(f.next);
  if (weak) errors.next = weak;
  else if (f.next !== f.confirm) errors.confirm = "admin:settings.password.errors.mismatch";
  if (f.code.length !== TOTP_LENGTH) errors.code = "admin:settings.password.errors.codeLength";
  return errors;
}
