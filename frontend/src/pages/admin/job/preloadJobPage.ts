/**
 * Fetch the job page's chunk ahead of the click (same module the route lazy-loads,
 * so the browser fetches it once). Called when the home page mounts and when a
 * job row is approached, so opening a job shows the page, not a fallback.
 */
export function preloadJobPage(): void {
  // Swallow a failed fetch: after a deploy an old tab's chunk URL is gone, and this
  // runs on every row hover, so an unhandled rejection would report to Sentry each
  // time. The real navigation goes through `lazyWithRetry`, which recovers properly.
  import("./AdminJobPage").catch(() => {});
}
