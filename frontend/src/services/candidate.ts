/**
 * Candidate self-service API client (Sprint 11 / #608).
 *
 * Wraps:
 *   GET    /api/candidate/me
 *   PATCH  /api/candidate/me
 *   POST   /api/candidate/me/resume          (multipart)
 *   DELETE /api/candidate/me/resume
 *   POST   /auth/me/password                  (role-agnostic in-session change)
 *   POST   /api/candidate/me/export           (async build → emailed link)
 *   PATCH  /api/candidate/me/email-preferences (status-update emails on/off)
 *   POST   /api/email/unsubscribe             (the emailed link, no login)
 */

import api from "@/services/api";
import type { CandidateApplicationState } from "@/types/enums";

export interface CandidateMeRead {
  id: number;
  email: string;
  full_name: string;
  // Optional — only full_name + email are mandatory profile identity.
  // Phone / LinkedIn / resume are autofill metadata for the apply form
  // (Sprint 11 PR A). null after a deletion-PII-scrub too.
  phone: string | null;
  linkedin_url: string | null;
  resume_path: string | null;
  // Display label for resume_path — set on upload from the user's
  // original filename, editable later via PATCH (basename only;
  // extension is locked to the stored file's).
  resume_filename: string | null;
  consent_given_at: string | null;
  consent_policy_version: string | null;
  created_at: string;
  // When the candidate stopped the status-update emails (decline, job
  // closed); null while they are sent.
  status_emails_off_at?: string | null;
}

export interface CandidateMeUpdate {
  full_name?: string;
  // Explicit null clears the column (the backend validator accepts it).
  phone?: string | null;
  linkedin_url?: string | null;
  resume_filename?: string | null;
}

export async function getMe(): Promise<CandidateMeRead> {
  const res = await api.get<CandidateMeRead>("/api/candidate/me");
  return res.data;
}

export async function patchMe(patch: CandidateMeUpdate): Promise<CandidateMeRead> {
  const res = await api.patch<CandidateMeRead>("/api/candidate/me", patch);
  return res.data;
}

/** Turn the status-update emails (decline, job closed) on or off. */
export async function setStatusEmails(enabled: boolean): Promise<CandidateMeRead> {
  const res = await api.patch<CandidateMeRead>("/api/candidate/me/email-preferences", {
    status_emails: enabled,
  });
  return res.data;
}

/** The unsubscribe link in a status email: the token is the proof, no login. */
export async function unsubscribeByToken(token: string): Promise<void> {
  await api.post("/api/email/unsubscribe", null, { params: { token } });
}

export async function uploadResume(file: File): Promise<CandidateMeRead> {
  const data = new FormData();
  data.append("resume", file, file.name);
  const res = await api.post<CandidateMeRead>("/api/candidate/me/resume", data, {
    headers: { "Content-Type": "multipart/form-data" },
  });
  return res.data;
}

export async function deleteResume(): Promise<CandidateMeRead> {
  const res = await api.delete<CandidateMeRead>("/api/candidate/me/resume");
  return res.data;
}

export async function changePassword(
  currentPassword: string,
  newPassword: string,
): Promise<void> {
  await api.post("/auth/me/password", {
    current_password: currentPassword,
    new_password: newPassword,
  });
}

export async function requestDataExport(): Promise<void> {
  await api.post("/api/candidate/me/export");
}

/* -------------------------------------------------------------------------
 * Account deletion (#611) — two-step GDPR self-service flow
 * ----------------------------------------------------------------------- */

/** Authenticated request: initiates deletion for the logged-in candidate. */
export async function requestAccountDeletion(): Promise<void> {
  await api.post("/api/candidate/me/deletion-request");
}

/** Anonymous request by email — used if the candidate no longer has access to their account. */
export async function requestAccountDeletionByEmail(email: string): Promise<void> {
  await api.post("/api/candidate/deletion-request", { email });
}

export interface DeletionTokenCheck {
  valid: boolean;
  email?: string;
}

export async function checkDeletionToken(token: string): Promise<DeletionTokenCheck> {
  const res = await api.get<DeletionTokenCheck>("/api/candidate/deletion-confirm", {
    params: { token },
  });
  return res.data;
}

export async function confirmAccountDeletion(token: string): Promise<void> {
  await api.post("/api/candidate/deletion-confirm", { token });
}

/* -------------------------------------------------------------------------
 * Application list + detail (Sprint 11 / #609)
 *
 * The candidate-facing API deliberately never surfaces raw application
 * status or admin notes. It sends a coarse `state` (mapped on the backend)
 * and the derived `editable` / `withdrawable` flags.
 * ----------------------------------------------------------------------- */

export interface CandidateApplicationJobSummary {
  id: number;
  title: string;
  closed: boolean;
}

export interface CandidateApplicationJobDetail {
  id: number;
  title: string;
  description: string;
  closed: boolean;
}

export interface CandidateApplicationListItem {
  id: number;
  submitted_at: string;
  state: CandidateApplicationState;
  editable: boolean;
  job: CandidateApplicationJobSummary;
}

export interface CandidateApplicationMyAnswers {
  service_concept: string | null;
  salary_expectations: string | null;
  strength: string | null;
  growth_area: string | null;
}

export interface CandidateApplicationResumeMeta {
  filename: string;
  snapshot_present: boolean;
}

export interface CandidateApplicationDetail {
  id: number;
  submitted_at: string;
  state: CandidateApplicationState;
  editable: boolean;
  withdrawable: boolean;
  job: CandidateApplicationJobDetail;
  my_answers: CandidateApplicationMyAnswers;
  resume: CandidateApplicationResumeMeta | null;
}

export interface CandidateApplicationsPage {
  items: CandidateApplicationListItem[];
  next_cursor: string | null;
}

export async function listMyApplications(
  cursor?: string,
): Promise<CandidateApplicationsPage> {
  const res = await api.get<CandidateApplicationsPage>(
    "/api/candidate/me/applications",
    { params: cursor ? { cursor } : undefined },
  );
  return {
    items: res.data?.items ?? [],
    next_cursor: res.data?.next_cursor ?? null,
  };
}

export async function getMyApplication(
  applicationId: number,
): Promise<CandidateApplicationDetail> {
  const res = await api.get<CandidateApplicationDetail>(
    `/api/candidate/me/applications/${applicationId}`,
  );
  return res.data;
}

export async function fetchApplicationResumeBlob(applicationId: number): Promise<Blob> {
  const res = await api.get<Blob>(
    `/api/candidate/me/applications/${applicationId}/resume`,
    { responseType: "blob" },
  );
  return res.data;
}

export async function patchMyApplication(
  applicationId: number,
  form: FormData,
): Promise<CandidateApplicationDetail> {
  const res = await api.patch<CandidateApplicationDetail>(
    `/api/candidate/me/applications/${applicationId}`,
    form,
    { headers: { "Content-Type": "multipart/form-data" } },
  );
  return res.data;
}

export async function withdrawApplication(applicationId: number): Promise<void> {
  await api.post(`/api/candidate/me/applications/${applicationId}/withdraw`);
}
