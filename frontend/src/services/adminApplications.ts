import type { CursorPage } from "@/hooks/useInfiniteList";
import api from "@/services/api";
import type { AuditLogRead } from "@/types/audit";
import type {
  ApplicationNoteRead,
  ApplicationRead,
  ApplicationStatusUpdate,
  ApplicationWithDetails,
  DeclineEmailPreview,
} from "@/types/candidates";
import type { ApplicationStatus } from "@/types/enums";
export interface ApplicationListParams {
  status?: ApplicationStatus;
  job_id?: number;
  candidate_id?: number;
  q?: string;
  cursor?: string | null;
  limit?: number;
  sort?: "name" | "created_at" | "status";
  order?: "asc" | "desc";
  sort2?: "name" | "created_at" | "status";
  order2?: "asc" | "desc";
  include_deleted?: boolean;
}

export async function getApplications(
  params?: ApplicationListParams,
  signal?: AbortSignal,
): Promise<CursorPage<ApplicationWithDetails>> {
  const query: Record<string, string | number | boolean> = {};
  if (params?.status) query.status = params.status;
  if (params?.job_id != null) query.job_id = params.job_id;
  if (params?.candidate_id != null) query.candidate_id = params.candidate_id;
  if (params?.q?.trim()) query.q = params.q.trim();
  if (params?.cursor) query.cursor = params.cursor;
  if (params?.limit != null) query.limit = params.limit;
  if (params?.sort) query.sort = params.sort;
  if (params?.order) query.order = params.order;
  if (params?.sort2) query.sort2 = params.sort2;
  if (params?.order2) query.order2 = params.order2;
  if (params?.include_deleted) query.include_deleted = true;
  const res = await api.get<CursorPage<ApplicationWithDetails>>(
    "/api/admin/applications",
    { params: query, signal },
  );
  return res.data;
}

export async function getApplication(
  id: number,
  signal?: AbortSignal,
): Promise<ApplicationWithDetails> {
  const res = await api.get<ApplicationWithDetails>(`/api/admin/applications/${id}`, {
    signal,
  });
  return res.data;
}

export interface ApplicationActivityParams {
  cursor?: string | null;
  limit?: number;
}

export async function getApplicationActivity(
  id: number,
  params?: ApplicationActivityParams,
  signal?: AbortSignal,
): Promise<CursorPage<AuditLogRead>> {
  const query: Record<string, string | number> = {};
  if (params?.cursor) query.cursor = params.cursor;
  if (params?.limit != null) query.limit = params.limit;
  const res = await api.get<CursorPage<AuditLogRead>>(
    `/api/admin/applications/${id}/activity`,
    { params: query, signal },
  );
  return res.data;
}

export async function updateApplicationNotes(
  appId: number,
  adminNotes: string | null,
): Promise<ApplicationRead> {
  const res = await api.put<ApplicationRead>(`/api/admin/applications/${appId}/notes`, {
    admin_notes: adminNotes,
  });
  return res.data;
}

/** The application's notes, newest first. */
export async function getApplicationNotes(
  appId: number,
  signal?: AbortSignal,
): Promise<ApplicationNoteRead[]> {
  const res = await api.get<ApplicationNoteRead[]>(`/api/admin/applications/${appId}/notes`, {
    signal,
  });
  return res.data;
}

/** Add a note by the calling admin. The server strips the body (at most 4000 characters). */
export async function createApplicationNote(
  appId: number,
  body: string,
): Promise<ApplicationNoteRead> {
  const res = await api.post<ApplicationNoteRead>(`/api/admin/applications/${appId}/notes`, {
    body,
  });
  return res.data;
}

export async function updateApplicationNote(
  appId: number,
  noteId: number,
  body: string,
): Promise<ApplicationNoteRead> {
  const res = await api.patch<ApplicationNoteRead>(
    `/api/admin/applications/${appId}/notes/${noteId}`,
    { body },
  );
  return res.data;
}

export async function deleteApplicationNote(appId: number, noteId: number): Promise<void> {
  await api.delete(`/api/admin/applications/${appId}/notes/${noteId}`);
}

export async function updateApplicationStatus(
  appId: number,
  body: ApplicationStatusUpdate,
): Promise<ApplicationRead> {
  const res = await api.put<ApplicationRead>(
    `/api/admin/applications/${appId}/status`,
    body,
  );
  return res.data;
}

/** The decline email this candidate would get now, from the real template. Sends nothing. */
export async function getDeclineEmailPreview(
  appId: number,
  signal?: AbortSignal,
): Promise<DeclineEmailPreview> {
  const res = await api.get<DeclineEmailPreview>(
    `/api/admin/applications/${appId}/decline-email`,
    { signal },
  );
  return res.data;
}

/** Replaces the application's CV (and the profile's, when it was the same file). Answers with the application. */
export async function replaceApplicationResume(appId: number, file: File): Promise<ApplicationWithDetails> {
  const data = new FormData();
  data.append("resume", file, file.name);
  const res = await api.put<ApplicationWithDetails>(`/api/admin/applications/${appId}/resume`, data, {
    headers: { "Content-Type": "multipart/form-data" },
  });
  return res.data;
}

export async function deleteApplication(appId: number): Promise<void> {
  await api.delete(`/api/admin/applications/${appId}`);
}
