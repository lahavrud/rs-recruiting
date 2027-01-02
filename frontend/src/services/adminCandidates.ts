import type { CursorPage } from "@/hooks/useInfiniteList";
import api from "@/services/api";
import type { CandidateActivityEvent } from "@/types/audit";
import type { CandidateAdminRead, CandidateListRow, CandidateSearchHit } from "@/types/candidates";
import type { ApplicationStatus } from "@/types/enums";
import { apiErrorInfo } from "@/utils/mfa";

export interface CandidateListParams {
  cursor?: string | null;
  limit?: number;
}

export interface CandidateSearchParams extends CandidateListParams {
  q?: string;
  sort?: "name" | "created_at";
  order?: "asc" | "desc";
  has_account?: boolean | null;
  include_deleted?: boolean;
}

export async function getCandidates(
  params?: CandidateSearchParams,
  signal?: AbortSignal,
): Promise<CursorPage<CandidateAdminRead>> {
  const query: Record<string, string | number | boolean> = {};
  if (params?.cursor) query.cursor = params.cursor;
  if (params?.limit != null) query.limit = params.limit;
  if (params?.q) query.q = params.q;
  if (params?.sort) query.sort = params.sort;
  if (params?.order) query.order = params.order;
  if (params?.has_account != null) query.has_account = params.has_account;
  if (params?.include_deleted) query.include_deleted = true;
  const res = await api.get<CursorPage<CandidateAdminRead>>("/api/admin/candidates", {
    params: query,
    signal,
  });
  return res.data;
}

export interface CandidateRowsParams extends CandidateListParams {
  q?: string;
  stage?: ApplicationStatus;
  job_id?: number;
  has_cv?: boolean;
  no_applications?: boolean;
  include_deleted?: boolean;
  sort?: "activity" | "created_at" | "name";
}

/** The candidates page: people with their applications, narrowed, sorted, keyset-paged. */
export async function getCandidateRows(
  params: CandidateRowsParams = {},
  signal?: AbortSignal,
): Promise<CursorPage<CandidateListRow>> {
  const query: Record<string, string | number | boolean> = {};
  if (params.cursor) query.cursor = params.cursor;
  if (params.limit != null) query.limit = params.limit;
  if (params.q) query.q = params.q;
  if (params.stage) query.stage = params.stage;
  if (params.job_id != null) query.job_id = params.job_id;
  if (params.has_cv) query.has_cv = true;
  if (params.no_applications) query.no_applications = true;
  if (params.include_deleted) query.include_deleted = true;
  if (params.sort) query.sort = params.sort;
  const res = await api.get<CursorPage<CandidateListRow>>("/api/admin/candidates/list", { params: query, signal });
  return res.data;
}

/** The admin's person search: at most 10 people by name, each with their applications. */
export async function searchCandidates(q: string, signal?: AbortSignal): Promise<CandidateSearchHit[]> {
  const res = await api.get<CandidateSearchHit[]>("/api/admin/candidates/search", { params: { q }, signal });
  return res.data;
}

export async function getCandidate(
  id: number,
  signal?: AbortSignal,
): Promise<CandidateAdminRead> {
  const res = await api.get<CandidateAdminRead>(`/api/admin/candidates/${id}`, {
    signal,
  });
  return res.data;
}

export async function deleteCandidate(id: number): Promise<void> {
  await api.delete(`/api/admin/candidates/${id}`);
}

/**
 * Where a failed erase stands. 409: another admin erased the candidate first;
 * 404: the retention purge removed them. Neither can succeed on a retry.
 */
export function deleteFailureKind(error: unknown): "alreadyDeleted" | "notFound" | "failed" {
  const { status } = apiErrorInfo(error);
  if (status === 409) return "alreadyDeleted";
  if (status === 404) return "notFound";
  return "failed";
}

/** i18n key of the toast for a failed erase (see `deleteFailureKind`). */
export const DELETE_FAILURE_KEYS = {
  alreadyDeleted: "admin:candidates.errors.alreadyDeleted",
  notFound: "admin:candidates.record.notFound",
  failed: "admin:candidates.errors.deleteFailed",
} as const;

export async function getCandidateActivity(
  id: number,
  params?: CandidateListParams,
  signal?: AbortSignal,
): Promise<CursorPage<CandidateActivityEvent>> {
  const query: Record<string, string | number> = {};
  if (params?.cursor) query.cursor = params.cursor;
  if (params?.limit != null) query.limit = params.limit;
  const res = await api.get<CursorPage<CandidateActivityEvent>>(
    `/api/admin/candidates/${id}/activity`,
    { params: query, signal },
  );
  return res.data;
}

// fetchResumeBlob is in this file because it's exclusively used in the
// candidates admin flow, even though the endpoint is not admin-namespaced.
export async function fetchResumeBlob(fileKey: string): Promise<Blob> {
  const res = await api.get<Blob>(`/api/resumes/${fileKey}`, {
    responseType: "blob",
  });
  return res.data;
}
