import { lazyWithRetry } from "@/utils/lazyWithRetry";

// The pages the admin sidebar links to. Shared by the router and by the sidebar, which preloads their chunks on idle.
export const AdminHomePage = lazyWithRetry(() => import("@/pages/admin/home/AdminHomePage"));
export const AdminCompaniesPage = lazyWithRetry(() => import("@/pages/admin/AdminCompaniesPage"));
export const AdminCandidatesListPage = lazyWithRetry(() => import("@/pages/admin/candidates/CandidatesList"));
// One person's record (`/admin/candidates/:id`), until the person page replaces it.
export const AdminCandidatesPage = lazyWithRetry(() => import("@/pages/admin/AdminCandidatesPage"));
export const AdminSettingsPage = lazyWithRetry(() => import("@/pages/admin/settings/AdminSettingsPage"));
