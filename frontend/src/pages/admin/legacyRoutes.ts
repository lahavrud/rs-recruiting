/**
 * Admin routes that were removed, and where each one lives now. Old bookmarks,
 * emails (the company-posted-job email links `/admin/jobs`) and browser history
 * still reach them, so each redirects instead of answering 404. The router and
 * its tests read this one list.
 *
 * None of these carried a job and a candidate, so there is no `?stage=` or
 * `?candidate=` to keep: `/admin/jobs/:jobId` already is the new job page.
 *
 * The old application record, `/admin/applications/:id`, is not in this list:
 * its new place (the job page with the candidate open) depends on the
 * application's job, which only a fetch can tell, and the list is synchronous.
 * `ApplicationRecordRoute` redirects it.
 */

/** The home's tab of every job that is not open (closed or waiting for approval). */
const HOME_NOT_OPEN = "/admin?tab=closed";

export interface LegacyRoute {
  path: string;
  /** The new place for this URL, from its query string. */
  to: (search: URLSearchParams) => string;
}

/**
 * Navigation state of the links inside the old applications pages: with it,
 * `/admin/applications/:id` still opens the old record (until PR 5b removes
 * it) instead of redirecting to the job page. An emailed or bookmarked link
 * carries no state, so it redirects.
 */
export const OLD_RECORD_STATE = { oldRecord: true } as const;

export function isOldRecordState(state: unknown): boolean {
  return typeof state === "object" && state !== null && (state as { oldRecord?: unknown }).oldRecord === true;
}

/**
 * Navigation state the old record's address takes once it knows it leads
 * nowhere (no such application, or the fetch failed): the nav, which shrinks
 * to icons while the address may still become the job page, opens again.
 */
export const UNRESOLVED_RECORD_STATE = { recordUnresolved: true } as const;

export function isUnresolvedRecordState(state: unknown): boolean {
  return (
    typeof state === "object" && state !== null && (state as { recordUnresolved?: unknown }).recordUnresolved === true
  );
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
    // The old account page, now the settings page (its profile tab).
    path: "/admin/profile",
    to: () => "/admin/settings",
  },
];
