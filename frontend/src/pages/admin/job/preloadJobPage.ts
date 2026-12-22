import { lazyWithRetry } from "@/utils/lazyWithRetry";

/** The job page's route component. The router renders it; the home preloads it. */
export const AdminJobRoute = lazyWithRetry(() => import("./AdminJobPage"));

/**
 * Fetch the job page's chunk ahead of the click, through the same lazy route
 * the router renders, so once it has loaded, opening a job renders the page at
 * once instead of suspending into the route skeleton. Called when the home page
 * mounts and when a job row is approached. A failed fetch is swallowed (after a
 * deploy an old tab's chunk URL is gone, and this runs on every row hover, so
 * an unhandled rejection would report to Sentry each time); the real navigation
 * fetches again and recovers through `lazyWithRetry`.
 */
export function preloadJobPage(): void {
  AdminJobRoute.preload();
}
