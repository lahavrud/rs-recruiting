export type RouteDirection = "forward" | "back";

function depth(pathname: string): number {
  return pathname.split("/").filter(Boolean).length;
}

/**
 * Which way an admin navigation reads: "back" for the browser's Back (a POP) or
 * a shallower route (job to home, by link or by Back); everything else, deeper
 * or sideways (sidebar, home to job, job to job), is "forward". Back reverses
 * the travel of the page transition.
 */
export function routeDirection(from: string, to: string, navigationType: "POP" | "PUSH" | "REPLACE"): RouteDirection {
  return navigationType === "POP" || depth(to) < depth(from) ? "back" : "forward";
}

/** Horizontal travel (px) the new page starts from: RTL reads right to left, so forward enters from the left. */
export function travelFrom(direction: RouteDirection, px: number): number {
  return direction === "forward" ? -px : px;
}
