import api from "@/services/api";
import type {
  JobAdminCreate,
  JobAdminDetail,
  JobAdminUpdate,
  JobApplicationCounts,
  JobRead,
} from "@/types/jobs";

export async function approveJob(jobId: number): Promise<JobRead> {
  const res = await api.post<JobRead>(`/api/admin/jobs/${jobId}/approve`);
  return res.data;
}

export async function rejectJob(jobId: number): Promise<void> {
  await api.post(`/api/admin/jobs/${jobId}/reject`);
}

export async function contactJob(jobId: number, note: string): Promise<void> {
  await api.post(`/api/admin/jobs/${jobId}/contact`, { admin_note: note });
}

export async function getJob(id: number, signal?: AbortSignal): Promise<JobAdminDetail> {
  const res = await api.get<JobAdminDetail>(`/api/admin/jobs/${id}`, { signal });
  return res.data;
}

export async function createJob(body: JobAdminCreate): Promise<JobRead> {
  const res = await api.post<JobRead>("/api/admin/jobs", body);
  return res.data;
}

export async function updateJob(id: number, body: JobAdminUpdate): Promise<JobRead> {
  const res = await api.put<JobRead>(`/api/admin/jobs/${id}`, body);
  return res.data;
}

export async function deleteJob(id: number): Promise<void> {
  await api.delete(`/api/admin/jobs/${id}`);
}

/** Per-job pipeline counts and new-candidate names, ordered by what needs attention. */
export async function getJobApplicationCounts(
  signal?: AbortSignal,
): Promise<JobApplicationCounts[]> {
  const res = await api.get<JobApplicationCounts[]>(
    "/api/admin/jobs/application-counts",
    { signal },
  );
  return res.data;
}
