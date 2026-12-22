export type RouteDirection = "forward" | "back";

/** Navigation state that marks a link as "up" (the explicit way back to a parent list). */
export const UP_STATE = { up: true } as const;

export function isUpState(state: unknown): boolean {
  return typeof state === "object" && state !== null && "up" in state && state.up === true;
}

/**
 * Which way an admin navigation reads. "back" only for the browser's Back (a POP to an earlier
 * history entry) and for an explicit up-link (one that passes UP_STATE as navigation state, such as
 * "all jobs"). Every other navigation, sidebar clicks included, is "forward", even to a shallower
 * route. Back reverses the travel of the page transition.
 */
export function routeDirection(
  navigationType: "POP" | "PUSH" | "REPLACE",
  /** `history.state.idx` before and after (React Router numbers history entries): tells Back from Forward on a POP. */
  idx?: { from: number; to: number },
  /** The new location's state. */
  state?: unknown,
): RouteDirection {
  if (navigationType === "POP") return idx && idx.to < idx.from ? "back" : "forward";
  return isUpState(state) ? "back" : "forward";
}

/** Horizontal travel (px) the new page starts from: RTL reads right to left, so forward enters from the left. */
export function travelFrom(direction: RouteDirection, px: number): number {
  return direction === "forward" ? -px : px;
}
