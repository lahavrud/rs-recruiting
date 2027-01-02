import type { ApplicationStatus } from "@/types/enums";
import type { components } from "@/types/generated";

type Schemas = components["schemas"];

// Response/read DTOs aliased to the generated OpenAPI types (regenerated + diffed
// in CI). Request bodies + client-only form shapes stay hand-written below.
export type CandidateProfileRead = Schemas["CandidateProfileRead"];
export type ApplicationRead = Schemas["ApplicationRead"];
/** Public apply response — intentionally carries no profile data. */
export type ApplicationSubmitted = Schemas["ApplicationSubmitted"];
export type ApplicationWithDetails = Schemas["ApplicationWithDetails"];
/** RS's decline email for one application, rendered as it would be sent now. */
export type DeclineEmailPreview = Schemas["DeclineEmailPreview"];
/** An admin's note on an application; `author_email` is null once the author is deleted. */
export type ApplicationNoteRead = Schemas["ApplicationNoteRead"];
/** A person found by the admin's search, with every application (newest first). */
export type CandidateSearchHit = Schemas["CandidateSearchHit"];
export type CandidateSearchApplication = Schemas["CandidateSearchApplication"];
/** One person on the candidates page: contact, applications, last activity, and why the search matched. */
export type CandidateListRow = Schemas["CandidateListRow"];
export type CandidateListMatch = Schemas["CandidateListMatch"];

export interface ApplicationStatusUpdate {
  status: ApplicationStatus;
  admin_notes?: string | null;
  /** Apply only while the application is still in this status, else 409 (a safe undo). */
  expected_status?: ApplicationStatus | null;
  /**
   * False sends the candidate nothing: the admin chose "no email" when declining, or the move
   * takes an earlier one back (an undo). Honoured only with `expected_status`.
   */
  notify_candidate?: boolean;
}

/** Mirrors backend CandidateAdminRead — richer admin view with account + tombstone fields. */
export interface CandidateAdminRead {
  id: number;
  full_name: string;
  email: string;
  phone: string | null;
  resume_path: string | null;
  resume_summary: string | null;
  linkedin_url: string | null;
  created_at: string;
  deleted_at: string | null;
  has_account: boolean;
  is_deleted: boolean;
  user_email: string | null;
  user_is_active: boolean | null;
}

/**
 * Mirrors backend CandidateAdminDetail (`GET /api/admin/candidates/:id`): the admin read plus the
 * person's last activity, dated by the candidates list's definition so the page and the row agree.
 */
export interface CandidateAdminDetail extends CandidateAdminRead {
  last_activity: string;
}

/**
 * Form input shape for the application form — client-only. Submitted as
 * multipart/form-data to POST /api/candidates/apply (the file is handled
 * separately as File | null), so it has no standalone backend schema.
 */
export interface CandidateApplicationForm {
  job_id: number;
  full_name: string;
  email: string;
  phone: string;
  linkedin_url: string;
  // Interview questions
  service_concept: string;
  salary_expectations: string;
  growth_area: string;
  strength: string;
}
