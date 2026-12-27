import { lazyWithRetry } from "@/utils/lazyWithRetry";

// The pages the admin sidebar links to. Shared by the router and by the sidebar, which preloads their chunks on idle.
export const AdminHomePage = lazyWithRetry(() => import("@/pages/admin/home/AdminHomePage"));
export const AdminCompaniesPage = lazyWithRetry(() => import("@/pages/admin/AdminCompaniesPage"));
export const AdminCandidatesPage = lazyWithRetry(() => import("@/pages/admin/AdminCandidatesPage"));
export const AdminSettingsPage = lazyWithRetry(() => import("@/pages/admin/settings/AdminSettingsPage"));
