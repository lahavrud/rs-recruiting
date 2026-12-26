/**
 * Admin routes that were removed, and where each one lives now. Old bookmarks,
 * emails (the company-posted-job email links `/admin/jobs`) and browser history
 * still reach them, so each redirects instead of answering 404. The router and
 * its tests read this one list.
 *
 * None of these carried a job and a candidate, so there is no `?stage=` or
 * `?candidate=` to keep: `/admin/jobs/:jobId` already is the new job page.
 */

/** The home's tab of every job that is not open (closed or waiting for approval). */
const HOME_NOT_OPEN = "/admin?tab=closed";

export interface LegacyRoute {
  path: string;
  /** The new place for this URL, from its query string. */
  to: (search: URLSearchParams) => string;
}

export const LEGACY_ADMIN_ROUTES: LegacyRoute[] = [
  {
    // The old jobs list; its status filter picked closed or pending jobs.
    path: "/admin/jobs",
    to: (q) => {
      const status = q.get("status");
      return status === "PENDING_APPROVAL" || status === "CLOSED" ? HOME_NOT_OPEN : "/admin";
    },
  },
  {
    // The old review queue: new applications, pending jobs and pending companies.
    path: "/admin/review",
    to: (q) => {
      const tab = q.get("tab");
      if (tab === "jobs") return HOME_NOT_OPEN;
      if (tab === "companies") return "/admin/companies?view=pending";
      return "/admin";
    },
  },
  {
    // The old account page, now the settings page's sections.
    path: "/admin/profile",
    to: () => "/admin/settings",
  },
];
