import api from "@/services/api";
import type { AdminProfile, AdminProfileUpdate } from "@/types/auth";

/** The calling admin's login email, name and phone. */
export async function getMyAdminProfile(): Promise<AdminProfile> {
  const response = await api.get<AdminProfile>("/api/admin/me/profile");
  return response.data;
}

/** Save the admin's name and phone; fields left out keep their value. */
export async function updateMyAdminProfile(update: AdminProfileUpdate): Promise<AdminProfile> {
  const response = await api.patch<AdminProfile>("/api/admin/me/profile", update);
  return response.data;
}
