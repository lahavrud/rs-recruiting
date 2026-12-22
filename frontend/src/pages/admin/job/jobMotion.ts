import type { Transition } from "motion/react";

/**
 * The page's motion language: calm, critically damped springs (no overshoot),
 * so nothing bounces. Durations are the perceived time, not the physics tail.
 */
export function calm(visualDuration: number): Transition {
  return { type: "spring", visualDuration, bounce: 0 };
}

/** A press that fails: one push, damping ratio ~1.1, so it settles without wobble. */
export const PUSH: Transition = { type: "spring", stiffness: 900, damping: 66 };

/** Old page out, then new page in; never both on screen. */
export const PAGE_OUT_S = 0.1;
export const PAGE_IN_S = 0.2;
export const PAGE_SLIDE_PX = 8;
/** How long a confirmed button stays on screen before the next candidate. */
export const HOLD_MS = 900;
/** The name rests in its new stage before it folds into the count. */
export const REST_MS = 250;
/** A button that just appeared ignores presses for this long. */
export const ARM_MS = 400;
export const UNDO_MS = 6000;
