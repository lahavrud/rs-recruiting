import type { CursorPage } from "@/hooks/useInfiniteList";
import api from "@/services/api";
import type {
  CompanyProfileAdminCreate,
  CompanyProfileAdminUpdate,
  CompanyProfileRead,
} from "@/types/auth";
import type {
  ActiveCompanyRead,
  AdminCompanyPage,
  ApprovedCompanyRead,
  PendingCompanyCount,
  PendingCompanyRead,
} from "@/types/companies";

export interface PendingCompaniesParams {
  cursor?: string | null;
  limit?: number;
}

export interface ActiveCompaniesParams {
  cursor?: string | null;
  limit?: number;
  sort?: "name" | "created_at";
  order?: "asc" | "desc";
}

export async function getPendingCompanies(
  params?: PendingCompaniesParams,
  signal?: AbortSignal,
): Promise<CursorPage<PendingCompanyRead>> {
  const query: Record<string, string | number> = {};
  if (params?.cursor) query.cursor = params.cursor;
  if (params?.limit != null) query.limit = params.limit;
  const res = await api.get<CursorPage<PendingCompanyRead>>(
    "/api/admin/companies/pending",
    { params: query, signal },
  );
  return res.data;
}

/** Companies waiting for approval (approved ones not yet activated are not counted). */
export async function getPendingCompanyCount(): Promise<number> {
  const res = await api.get<PendingCompanyCount>("/api/admin/companies/pending/count");
  return res.data.count;
}

export async function approveCompany(userId: number): Promise<ApprovedCompanyRead> {
  const res = await api.post<ApprovedCompanyRead>(
    `/api/admin/companies/${userId}/approve`,
  );
  return res.data;
}

export async function rejectCompany(userId: number): Promise<void> {
  await api.post(`/api/admin/companies/${userId}/reject`);
}

export async function getActiveCompanies(
  params?: ActiveCompaniesParams,
  signal?: AbortSignal,
): Promise<CursorPage<ActiveCompanyRead>> {
  const query: Record<string, string | number> = {};
  if (params?.cursor) query.cursor = params.cursor;
  if (params?.limit != null) query.limit = params.limit;
  if (params?.sort) query.sort = params.sort;
  if (params?.order) query.order = params.order;
  const res = await api.get<CursorPage<ActiveCompanyRead>>("/api/admin/companies", {
    params: query,
    signal,
  });
  return res.data;
}

export async function deleteCompany(userId: number): Promise<void> {
  await api.delete(`/api/admin/companies/${userId}`);
}

export async function deleteOrphanCompany(profileId: number): Promise<void> {
  await api.delete(`/api/admin/companies/profile/${profileId}`);
}

export async function adminCreateCompany(
  body: CompanyProfileAdminCreate,
): Promise<CompanyProfileRead> {
  const res = await api.post<CompanyProfileRead>("/api/admin/companies", body);
  return res.data;
}

export async function getCompanyProfile(
  profileId: number,
  signal?: AbortSignal,
): Promise<CompanyProfileRead> {
  const res = await api.get<CompanyProfileRead>(
    `/api/admin/companies/profile/${profileId}`,
    { signal },
  );
  return res.data;
}

/** One company for the admin's company page, by its profile id. */
export async function getCompanyPage(profileId: number, signal?: AbortSignal): Promise<AdminCompanyPage> {
  const res = await api.get<AdminCompanyPage>(`/api/admin/companies/profile/${profileId}/page`, { signal });
  return res.data;
}

export async function updateCompanyProfile(
  profileId: number,
  body: CompanyProfileAdminUpdate,
): Promise<CompanyProfileRead> {
  const res = await api.put<CompanyProfileRead>(
    `/api/admin/companies/profile/${profileId}`,
    body,
  );
  return res.data;
}
