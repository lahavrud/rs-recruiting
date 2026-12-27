import { lazyWithRetry } from "@/utils/lazyWithRetry";

/** The company page's route component (`/admin/companies/:id`). */
export const AdminCompanyRoute = lazyWithRetry(() => import("./AdminCompanyPage"));
