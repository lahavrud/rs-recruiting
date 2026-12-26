import axios from "axios";

import { stageOf, type JobStageKey } from "@/components/admin/workspace/workspaceStages";
import type { ApplicationWithDetails } from "@/types/candidates";
import { ApplicationStatus } from "@/types/enums";


/** Per-status action config. Label keys live under `admin:jobPage.actions`. */
export interface StatusAction {
  /** Status the press moves the application to. */
  to: ApplicationStatus;
  /** `<key>` is the label, `<key>Done` its past tense. */
  key: string;
}

export interface StageActions {
  primary?: StatusAction;
  /** Company stages: record that the company dropped the candidate. */
  companyDrop?: StatusAction;
  /** RS declines the application (always behind a confirmation). */
  canDecline: boolean;
  /**
   * A declined application back into the pipeline, at the start of the stage
   * the decline came from: RS's own decline to new (the CV gets a fresh look),
   * the company's to the company stage. Sends nothing: the decline email has
   * gone out already. Withdrawn stays closed (the backend refuses it, and the
   * candidate may have applied again), and so do hired and "job closed".
   */
  reopen?: StatusAction;
}

const COMPANY_DROP: StatusAction = { to: ApplicationStatus.REJECTED_BY_COMPANY, key: "companyDrop" };

export function actionsFor(status: ApplicationStatus): StageActions {
  switch (status) {
    case ApplicationStatus.PENDING_ADMIN_REVIEW:
      return { primary: { to: ApplicationStatus.PENDING_CONTACT, key: "approve" }, canDecline: true };
    case ApplicationStatus.PENDING_CONTACT:
      return { primary: { to: ApplicationStatus.IN_ADMIN_REVIEW, key: "talked" }, canDecline: true };
    case ApplicationStatus.IN_ADMIN_REVIEW:
      return { primary: { to: ApplicationStatus.APPROVED_BY_ADMIN, key: "send" }, canDecline: true };
    case ApplicationStatus.APPROVED_BY_ADMIN:
      return { primary: { to: ApplicationStatus.INTERVIEWING, key: "interview" }, companyDrop: COMPANY_DROP, canDecline: false };
    case ApplicationStatus.INTERVIEWING:
      return { primary: { to: ApplicationStatus.OFFER, key: "offer" }, companyDrop: COMPANY_DROP, canDecline: false };
    case ApplicationStatus.OFFER:
      return { primary: { to: ApplicationStatus.HIRED, key: "hire" }, companyDrop: COMPANY_DROP, canDecline: false };
    case ApplicationStatus.REJECTED_BY_ADMIN:
      return { reopen: { to: ApplicationStatus.PENDING_ADMIN_REVIEW, key: "reopen" }, canDecline: false };
    case ApplicationStatus.REJECTED_BY_COMPANY:
      return { reopen: { to: ApplicationStatus.APPROVED_BY_ADMIN, key: "reopen" }, canDecline: false };
    default:
      return { canDecline: false };
  }
}

/** Key under `jobPage.ask` for a status. */
export function askKeyFor(status: ApplicationStatus): string {
  return stageOf(status) === "closed" && status !== ApplicationStatus.HIRED ? "closed" : status;
}

/** Errors a second try cannot fix (the message already says what to do); no retry is offered. */
export function isRetryable(errorKey: string): boolean {
  return errorKey === "generic" || errorKey === "tooMany";
}

/**
 * i18n key (under `jobPage.errors`) for a failed status update. Never the raw `detail`.
 * "changed": a guarded move (`expected_status`) found the application moved on meanwhile.
 */
export function errorKeyFor(err: unknown): string {
  const status = axios.isAxiosError(err) ? err.response?.status : undefined;
  if (status === 404) return "notFound";
  if (status === 409 && detailOf(err) === "application_status_conflict") return "changed";
  if (status === 409 || status === 422) return "notAllowed";
  if (status === 429) return "tooMany";
  return "generic";
}

function detailOf(err: unknown): unknown {
  const data: unknown = axios.isAxiosError(err) ? err.response?.data : undefined;
  return typeof data === "object" && data !== null ? (data as { detail?: unknown }).detail : undefined;
}

/** The contact send was refused because the company has no account, so there was nowhere to send. */
export function isNoAccountError(err: unknown): boolean {
  return axios.isAxiosError(err) && err.response?.status === 409 && detailOf(err) === "company_has_no_account";
}

/**
 * i18n key (under `jobPage.approval.errors`) for a failed job approve or reject.
 * 400 is the backend's "job is not pending approval" (decided elsewhere meanwhile).
 */
export function approvalErrorKeyFor(err: unknown): string {
  const status = axios.isAxiosError(err) ? err.response?.status : undefined;
  if (status === 404) return "notFound";
  if (status === 400) return "notPending";
  if (status === 429) return "tooMany";
  return "generic";
}

export function applicationsOfStage(items: ApplicationWithDetails[], stage: JobStageKey): ApplicationWithDetails[] {
  return items.filter((a) => stageOf(a.status) === stage);
}

export function stageCounts(items: ApplicationWithDetails[]): Record<JobStageKey, number> {
  const out: Record<JobStageKey, number> = { new: 0, contact: 0, review: 0, company: 0, closed: 0 };
  for (const a of items) out[stageOf(a.status)] += 1;
  return out;
}

/**
 * The candidate to move on to after `fromId` leaves its list: the one that now
 * sits at the same place, else the last one. `list` is the stage list as it was
 * BEFORE the move.
 */
export function nextAfter(list: ApplicationWithDetails[], fromId: number): ApplicationWithDetails | null {
  const i = list.findIndex((a) => a.id === fromId);
  if (i === -1) return list[0] ?? null;
  return list[i + 1] ?? list[i - 1] ?? null;
}

/** Keeps number ranges ("10,000–13,000") left-to-right inside Hebrew text. */
export function isolateRanges(text: string): string {
  return text.replace(/([\d,]+) ?([–-]) ?([\d,]+)/g, "\u2066$1$2$3\u2069");
}

/** A `tel:` href for a typed phone number: digits only, keeping a leading +. Null when nothing is left to dial. */
export function telHref(phone: string | null | undefined): string | null {
  const trimmed = (phone ?? "").trim();
  const digits = trimmed.replace(/\D/g, "");
  if (!digits) return null;
  return `tel:${trimmed.startsWith("+") ? "+" : ""}${digits}`;
}

/** International digits for wa.me from an Israeli number; null when it has none. */
export function whatsappNumber(phone: string | null | undefined): string | null {
  const digits = (phone ?? "").replace(/\D/g, "");
  if (!digits) return null;
  if (digits.startsWith("972")) return digits;
  return digits.startsWith("0") ? `972${digits.slice(1)}` : digits;
}

/** The CV this application was sent with; legacy rows have none, so the profile's latest stands in. */
export function resumeOf(app: Pick<ApplicationWithDetails, "resume_path" | "candidate">): string | null {
  return app.resume_path ?? app.candidate.resume_path ?? null;
}

export function firstName(fullName: string): string {
  return fullName.trim().split(/\s+/)[0] ?? fullName;
}

/** Each application once, first occurrence wins (pages can overlap a deep-linked one). */
export function dedupeById<T extends { id: number }>(items: T[]): T[] {
  const seen = new Set<number>();
  return items.filter((a) => (seen.has(a.id) ? false : (seen.add(a.id), true)));
}
