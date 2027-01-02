import axios from "axios";

import { JobStatus } from "@/types/enums";
import {
  JOB_DESC_MAX,
  JOB_LOCATION_MAX,
  JOB_REQ_MAX_COUNT,
  JOB_REQ_MIN_COUNT,
  JOB_REQ_TEXT_MAX,
  JOB_SHORT_DESC_MAX,
  JOB_TAG_MAX_COUNT,
  JOB_TAG_MAX_LEN,
  JOB_TITLE_MAX,
  type JobAdminCreate,
  type JobAdminUpdate,
  type JobRead,
} from "@/types/jobs";

import type { TFunction } from "i18next";

/**
 * The job form's values as the admin types them: text for every field (the salaries too, so a
 * half-typed number isn't coerced), the requirements one per line and the tags comma-separated.
 * `company_id` is only read when creating; a job's company can't change.
 */
export interface JobFormValues {
  company_id: number | null;
  title: string;
  location: string;
  salary_min: string;
  salary_max: string;
  short_description: string;
  description: string;
  requirements: string;
  tags: string;
  status: JobStatus;
  is_featured: boolean;
}

export type JobFormErrors = Partial<Record<keyof JobFormValues, string>>;

/** The form's top-to-bottom order, for `focusFirstError`. */
export const JOB_FORM_FIELDS = [
  "company_id",
  "title",
  "location",
  "salary_min",
  "salary_max",
  "short_description",
  "description",
  "requirements",
  "tags",
] as const;

/**
 * Salaries are whole monthly shekels. The column is a 32-bit integer and the server sets no upper
 * bound, so the form refuses more than seven digits: a typo is said under the field instead of
 * reaching the server (or the public job page).
 */
export const SALARY_MAX_DIGITS = 7;

export const JOB_STATUSES = [
  JobStatus.PUBLISHED,
  JobStatus.PENDING_APPROVAL,
  JobStatus.CLOSED,
] as const;

export function emptyJobForm(): JobFormValues {
  return {
    company_id: null,
    title: "",
    location: "",
    salary_min: "",
    salary_max: "",
    short_description: "",
    description: "",
    requirements: "",
    tags: "",
    // Admin-created jobs skip the approval queue (the endpoint's default too).
    status: JobStatus.PUBLISHED,
    is_featured: false,
  };
}

export function jobFormOf(job: JobRead): JobFormValues {
  return {
    company_id: job.company_id,
    title: job.title,
    location: job.location,
    salary_min: job.salary_min == null ? "" : String(job.salary_min),
    salary_max: job.salary_max == null ? "" : String(job.salary_max),
    short_description: job.short_description,
    description: job.description,
    requirements: job.requirements.map((r) => r.text).join("\n"),
    tags: job.tags.join(", "),
    status: job.status,
    is_featured: job.is_featured,
  };
}

// A list pasted from an email or a document keeps its bullets or numbers: they aren't part of
// the requirement. Only a real marker goes: a bullet glyph, or a dash, a star or "1." / "1)"
// followed by a space. What starts the requirement itself stays: "2.5 שנות ניסיון" (a numbered
// bullet with no space would turn it into "5 שנות"), "-5 דקות", "*חובה*", "5+ שנות".
const BULLET = /^(?:[•·▪◦]\s*|[-–—*]\s+|\d{1,2}[.)]\s+)/;

/** One requirement per line that has one, trimmed, without a leading bullet or number. */
// A line that is nothing but a marker ("-", "*", "1.") is an empty bullet, not a requirement.
const MARKER_ONLY = /^(?:[-–—•·▪◦*]+|\d{1,2}[.)])$/;

export function parseRequirements(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => !MARKER_ONLY.test(line))
    .map((line) => line.replace(BULLET, "").trim())
    .filter((line) => line.length > 0);
}

/** Comma-separated tags, trimmed, empty ones dropped, repeats (any case) kept once: the server's own rule. */
export function parseTags(text: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of text.split(/[,،]/)) {
    const tag = raw.trim();
    const key = tag.toLowerCase();
    if (!tag || seen.has(key)) continue;
    seen.add(key);
    out.push(tag);
  }
  return out;
}

// Whole shekels: bare digits, or thousands grouped by "," or "." (25,000 / 25.000 / 1,250,000).
// A separator followed by anything but three digits is a decimal ("22.5", "22,000.50") and is
// refused, never read as 225 or 2,200,050.
const SALARY_RE = /^(?:\d+|\d{1,3}(?:,\d{3})+|\d{1,3}(?:\.\d{3})+)$/;

/** A whole number of shekels, or null; spaces and a shekel sign typed with it are ignored. */
export function parseSalary(text: string): number | null {
  const typed = text.replace(/[\s₪]/g, "");
  if (!SALARY_RE.test(typed)) return null;
  return Number(typed.replace(/[,.]/g, ""));
}

/** The number of digits in a salary `parseSalary` read (leading zeros aside). */
function salaryDigits(value: number): number {
  return String(value).length;
}

/**
 * The form's own checks, the same limits as the server's schema (`JobAdminCreate` /
 * `JobAdminUpdate`), plus required title, location and description, which the server only
 * bounds by length. Keys are form fields, in `JOB_FORM_FIELDS`.
 */
export function validateJobForm(
  values: JobFormValues,
  t: TFunction,
  { isCreate }: { isCreate: boolean },
): JobFormErrors {
  const e: JobFormErrors = {};
  const required = t("common:validation.required");
  const tooLong = (max: number) => t("common:validation.tooLong", { max });

  if (isCreate && values.company_id == null)
    e.company_id = t("admin:jobs.form.errors.company");

  const text = (
    key: "title" | "location" | "short_description" | "description",
    max: number,
  ) => {
    const v = values[key].trim();
    if (!v) e[key] = required;
    else if (v.length > max) e[key] = tooLong(max);
  };
  text("title", JOB_TITLE_MAX);
  text("location", JOB_LOCATION_MAX);

  const min = parseSalary(values.salary_min);
  const max = parseSalary(values.salary_max);
  const tooLarge = t("admin:jobs.form.errors.salaryTooLarge", { max: SALARY_MAX_DIGITS });
  if (!values.salary_min.trim()) e.salary_min = required;
  else if (min == null) e.salary_min = t("admin:jobs.form.errors.salaryNumber");
  else if (salaryDigits(min) > SALARY_MAX_DIGITS) e.salary_min = tooLarge;
  if (!values.salary_max.trim()) e.salary_max = required;
  else if (max == null) e.salary_max = t("admin:jobs.form.errors.salaryNumber");
  else if (salaryDigits(max) > SALARY_MAX_DIGITS) e.salary_max = tooLarge;
  else if (min != null && max < min)
    e.salary_max = t("admin:jobs.form.errors.salaryOrder");

  text("short_description", JOB_SHORT_DESC_MAX);
  text("description", JOB_DESC_MAX);

  const reqs = parseRequirements(values.requirements);
  const longReq = reqs.findIndex((r) => r.length > JOB_REQ_TEXT_MAX);
  if (reqs.length < JOB_REQ_MIN_COUNT)
    e.requirements = t("common:validation.requirementsMin", { min: JOB_REQ_MIN_COUNT });
  else if (reqs.length > JOB_REQ_MAX_COUNT)
    e.requirements = t("admin:jobs.form.errors.requirementsMax", {
      max: JOB_REQ_MAX_COUNT,
    });
  else if (longReq >= 0)
    e.requirements = t("admin:jobs.form.errors.requirementTooLong", {
      n: longReq + 1,
      max: JOB_REQ_TEXT_MAX,
    });

  const tags = parseTags(values.tags);
  const longTag = tags.find((tag) => tag.length > JOB_TAG_MAX_LEN);
  if (tags.length > JOB_TAG_MAX_COUNT)
    e.tags = t("admin:jobs.form.errors.tagsMax", { max: JOB_TAG_MAX_COUNT });
  else if (longTag)
    e.tags = t("admin:jobs.form.errors.tagTooLong", {
      tag: longTag,
      max: JOB_TAG_MAX_LEN,
    });

  return e;
}

/** The create body (`POST /api/admin/jobs`). Call only on values that passed `validateJobForm`. */
export function createPayload(values: JobFormValues): JobAdminCreate {
  return {
    company_id: values.company_id!,
    title: values.title.trim(),
    location: values.location.trim(),
    salary_min: parseSalary(values.salary_min)!,
    salary_max: parseSalary(values.salary_max)!,
    short_description: values.short_description.trim(),
    description: values.description.trim(),
    requirements: parseRequirements(values.requirements).map((text) => ({ text })),
    tags: parseTags(values.tags),
    status: values.status,
    is_featured: values.is_featured,
  };
}

/**
 * The update body (`PUT /api/admin/jobs/{id}`, a partial update): only what differs from the
 * saved job, compared as the server would store it, so an unchanged field isn't rewritten (or
 * audited) and a colleague's change to another field isn't overwritten. A salary bound that
 * changed goes with the other one, so the server checks the pair (min ≤ max) itself.
 */
export function updatePayload(
  saved: JobFormValues,
  values: JobFormValues,
): JobAdminUpdate {
  const next = createPayload({ ...values, company_id: saved.company_id });
  const prev = createPayload(saved);
  const out: JobAdminUpdate = {};
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  for (const key of [
    "title",
    "location",
    "short_description",
    "description",
    "requirements",
    "tags",
    "status",
    "is_featured",
  ] as const) {
    if (!same(next[key], prev[key])) Object.assign(out, { [key]: next[key] });
  }
  if (next.salary_min !== prev.salary_min || next.salary_max !== prev.salary_max) {
    out.salary_min = next.salary_min;
    out.salary_max = next.salary_max;
  }
  return out;
}

/**
 * Whether the admin changed anything, compared as typed (a space added counts: closing then
 * asks before dropping it). Saving sends `updatePayload`, which ignores such no-op edits.
 */
export function isJobFormDirty(saved: JobFormValues, values: JobFormValues): boolean {
  return JSON.stringify(saved) !== JSON.stringify(values);
}

/**
 * Field errors for a save the server refused with a 422: each error's `loc` names the field
 * (`["body", "requirements", 0, "text"]` is a requirement). Empty when none is a form field;
 * the failure then belongs to the whole form.
 */
export function serverFieldErrors(err: unknown, t: TFunction): JobFormErrors {
  if (!axios.isAxiosError(err) || err.response?.status !== 422) return {};
  const detail: unknown = err.response.data?.detail;
  if (!Array.isArray(detail)) return {};
  const errors: JobFormErrors = {};
  const fields: readonly string[] = JOB_FORM_FIELDS;
  for (const item of detail as { loc?: unknown }[]) {
    const loc = Array.isArray(item?.loc) ? item.loc : [];
    const field = loc.find(
      (part): part is (typeof JOB_FORM_FIELDS)[number] =>
        typeof part === "string" && fields.includes(part),
    );
    if (field) errors[field] = t("admin:jobs.form.errors.rejected");
  }
  return errors;
}

/**
 * What saving a status change does, for the note under the status choice: nothing when the
 * status is unchanged. Closing sweeps the job's active applications and emails their candidates;
 * a change made here never emails the company, unlike the job page's approve and reject.
 */
export function statusNoteKeys(from: JobStatus | null, to: JobStatus): string[] {
  if (from === to) return [];
  if (from == null) {
    // Creating: only a job that won't be on the board needs a word.
    if (to === JobStatus.PENDING_APPROVAL)
      return ["admin:jobs.form.statusNotes.createPending"];
    if (to === JobStatus.CLOSED) return ["admin:jobs.form.statusNotes.createClosed"];
    return [];
  }
  const keys: string[] = [];
  if (to === JobStatus.CLOSED) keys.push("admin:jobs.form.statusNotes.close");
  if (to === JobStatus.PENDING_APPROVAL)
    keys.push("admin:jobs.form.statusNotes.unpublish");
  if (to === JobStatus.PUBLISHED)
    keys.push(
      from === JobStatus.CLOSED
        ? "admin:jobs.form.statusNotes.reopen"
        : "admin:jobs.form.statusNotes.publish",
    );
  if (from === JobStatus.PENDING_APPROVAL)
    keys.push("admin:jobs.form.statusNotes.noCompanyEmail");
  return keys;
}
