/**
 * Fetch the job page's chunk ahead of the click (same module the route lazy-loads,
 * so the browser fetches it once). Called when the home page mounts and when a
 * job row is approached, so opening a job shows the page, not a fallback.
 */
export function preloadJobPage(): void {
  void import("./AdminJobPage");
}
