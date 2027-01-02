import { AxiosError } from "axios";

import type { CursorPage } from "@/hooks/useInfiniteList";
import api from "@/services/api";
import type { ApplicationSubmitted, CandidateApplicationForm } from "@/types/candidates";
import type { JobCategoryRead, JobCategorySummary, JobPublicRead } from "@/types/jobs";
/** Fetch one page of published jobs for the public job board. */
export async function getPublicJobs(cursor: string | null = null): Promise<CursorPage<JobPublicRead>> {
  const params: Record<string, string> = {};
  if (cursor) params.cursor = cursor;
  const response = await api.get<CursorPage<JobPublicRead>>("/api/public/jobs", { params });
  return response.data;
}

/** The job hubs with their open-job counts. */
export async function getJobCategories(): Promise<JobCategorySummary[]> {
  const response = await api.get<JobCategorySummary[]>("/api/public/job-categories");
  return response.data;
}

/** One hub with its open jobs. Throws AxiosError 404 for an unknown slug; an empty hub is a 200. */
export async function getJobCategory(slug: string): Promise<JobCategoryRead> {
  const response = await api.get<JobCategoryRead>(
    `/api/public/job-categories/${encodeURIComponent(slug)}`,
  );
  // Same CloudFront quirk as getPublicJob: an API 404 can arrive as an HTML 200.
  const data: unknown = response.data;
  if (typeof data !== "object" || data === null || !Array.isArray((data as { jobs?: unknown }).jobs)) {
    throw new AxiosError(
      "category not found",
      AxiosError.ERR_BAD_RESPONSE,
      response.config,
      response.request,
      { ...response, status: 404, statusText: "Not Found" },
    );
  }
  return data as JobCategoryRead;
}

/** Fetch a single published job by ID. Throws AxiosError 404 if not found. */
export async function getPublicJob(id: number): Promise<JobPublicRead> {
  const response = await api.get<JobPublicRead>(`/api/public/jobs/${id}`);
  // CloudFront's SPA fallback (distribution-wide custom_error_response in the
  // infra repo's edge module) rewrites an API 404 into a 200 carrying
  // index.html, so "not found" can arrive as an HTML string (#1217). Anything
  // that isn't a job object is surfaced as the 404 the page already handles.
  const data: unknown = response.data;
  if (typeof data !== "object" || data === null || typeof (data as { id?: unknown }).id !== "number") {
    throw new AxiosError(
      "job not found",
      AxiosError.ERR_BAD_RESPONSE,
      response.config,
      response.request,
      { ...response, status: 404, statusText: "Not Found" },
    );
  }
  return response.data;
}

/**
 * Submit a candidate application as multipart/form-data.
 * resume is optional — pass null if not provided.
 */
export async function submitApplication(
  jobId: number,
  form: Omit<CandidateApplicationForm, "job_id">,
  resume: File | null,
  options?: { password?: string | null },
): Promise<ApplicationSubmitted> {
  const data = new FormData();

  // Append all text fields
  data.append("full_name", form.full_name);
  data.append("email", form.email);
  data.append("phone", form.phone);
  if (form.linkedin_url) data.append("linkedin_url", form.linkedin_url);
  if (form.service_concept) data.append("service_concept", form.service_concept);
  if (form.salary_expectations)
    data.append("salary_expectations", form.salary_expectations);
  if (form.growth_area) data.append("growth_area", form.growth_area);
  if (form.strength) data.append("strength", form.strength);

  // Legal consent — always true at this point (UI blocks submit otherwise).
  // The backend ignores these for logged-in candidates (consent already
  // captured at activation per Sprint 11 / #605).
  data.append("privacy_accepted", "true");
  data.append("terms_accepted", "true");

  // Optional claim-by-password (Sprint 11 / #606). When supplied alongside
  // an anonymous apply, the backend creates a pending candidate User +
  // activation token in the same transaction.
  if (options?.password) {
    data.append("password", options.password);
    data.append("password_confirm", options.password);
  }

  // Append resume file if provided
  if (resume) {
    data.append("resume", resume, resume.name);
  }

  // Explicit multipart Content-Type — the api instance defaults to
  // application/json, which would cause axios to JSON-stringify the
  // FormData and the backend's Form(...) parsers to see no fields.
  const response = await api.post<ApplicationSubmitted>(
    `/api/jobs/${jobId}/apply`,
    data,
    { headers: { "Content-Type": "multipart/form-data" } },
  );
  return response.data;
}
