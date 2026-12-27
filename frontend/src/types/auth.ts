import type { UserRole } from "@/types/enums";
import type { components } from "@/types/generated";

type Schemas = components["schemas"];

// Response/read DTOs aliased to the generated OpenAPI types (regenerated + diffed
// in CI). Request bodies stay hand-written below — the FE tightens their optional
// fields (generated renders them as `T | null`, a null the backend rejects).
/** Backend schema is named AccessTokenResponse. */
export type TokenResponse = Schemas["AccessTokenResponse"];
export type UserRead = Schemas["UserRead"];
export type CompanyProfileRead = Schemas["CompanyProfileRead"];
export type UserWithCompanyRead = Schemas["UserWithCompanyRead"];
/** Login: tokens, or `mfa_required` + `mfa_token` for the code step. */
export type LoginResponse = Schemas["LoginResponse"];
export type MfaEnrolmentStart = Schemas["MfaEnrolmentStartResponse"];
export type MfaEnrolmentConfirm = Schemas["MfaEnrolmentConfirmResponse"];
export type MfaRecoveryCodes = Schemas["MfaRecoveryCodesResponse"];
export type MfaStatus = Schemas["MfaStatusResponse"];
/** The calling admin's own details (login email, name, phone). */
export type AdminProfile = Schemas["AdminProfileRead"];

/** A partial update of the admin's details: a field left out keeps its value; null clears it. */
export interface AdminProfileUpdate {
  full_name?: string | null;
  phone?: string | null;
}

/** In-session password change. `mfa_code` is required when the user has MFA on (every enrolled admin). */
export interface ChangePasswordRequest {
  current_password: string;
  new_password: string;
  mfa_code?: string;
}

/** The second factor for a login: a TOTP code or a recovery code. */
export type MfaSecondFactor = { code: string } | { recovery_code: string };

export interface LoginRequest {
  email: string;
  password: string;
  remember_me?: boolean;
}

/** Decoded JWT payload — client-side only, never sent over the wire. */
export interface JwtPayload {
  sub: string; // user id
  email: string;
  role: UserRole;
  exp: number;
  /** MFA enrolled. A UI hint only: the backend enforces it on every request. */
  mfa?: boolean;
}

/** Company fields nested in the register request body — not a standalone backend
 *  schema (it rides inside Body_register_auth_register_post), so it stays local. */
export interface CompanyProfileCreate {
  name: string;
  company_id: string;
  contact_first_name: string;
  contact_last_name: string;
  contact_mobile_phone: string;
  contact_landline_phone?: string | null;
}

export interface CompanyProfileAdminCreate {
  name: string;
  company_id: string;
  address: string;
  contact_email: string;
  contact_first_name: string;
  contact_last_name: string;
  contact_mobile_phone: string;
  contact_landline_phone?: string | null;
}

/** All fields optional. */
export interface CompanyProfileAdminUpdate {
  name?: string;
  company_id?: string;
  address?: string;
  contact_email?: string;
  contact_first_name?: string;
  contact_last_name?: string;
  contact_mobile_phone?: string;
  contact_landline_phone?: string | null;
}
