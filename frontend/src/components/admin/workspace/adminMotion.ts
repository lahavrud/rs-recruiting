import type { Transition } from "motion/react";

/**
 * The one motion vocabulary of the admin workspace (home, job page, route
 * transition). Springs are critically damped (nothing bounces); every preset
 * has a reduced-motion form through `pick`. Durations are perceived time.
 */

/** The default workspace spring: short moves, counts, rows, route slide. */
export const SPRING: Transition = { type: "spring", stiffness: 420, damping: 38 };

/** A critically damped spring of a given perceived duration. */
export function calm(visualDuration: number): Transition {
  return { type: "spring", visualDuration, bounce: 0 };
}

/** A press that fails: one push, damping ratio ~1.1, so it settles without wobble. */
export const PUSH: Transition = { type: "spring", stiffness: 900, damping: 66 };

/** What reduced motion gets instead of a move: a plain fade. */
export const FADE_S = 0.12;
export const FADE: Transition = { duration: FADE_S };

/**
 * The stage accordion: a tween that has settled by ~280 ms (a spring's tail kept the column moving for
 * ~600 ms). Expo-out, no overshoot.
 */
export const ACCORDION: Transition = { duration: 0.28, ease: [0.16, 1, 0.3, 1] };
/** Reduced motion: a change is one frame, not a glide. */
export const INSTANT: Transition = { duration: 0 };

/** Springs by role. */
export const SWAP = calm(0.28);
export const OPEN = calm(0.28);
export const NUDGE = calm(0.22);
export const SETTLE = calm(0.26);

/** A page that replaces another starts this opaque, never from a blank frame. */
export const PAGE_START_OPACITY = 0.3;

/** Distances and durations. */
export const SLIDE_PX = 8;
export const ROLL_PX = 10;
export const PAGE_OUT_S = 0.1;
export const PAGE_IN_S = 0.2;
export const LIFT_FADE_S = 0.15;
export const GLIDE_DELAY_S = 0.2;
export const PRESS_DIM_S = 0.12;
export const LABEL_FADE_S = 0.16;
export const CHECK_DRAW = calm(0.28);

/** Timings of the approve sequence, in ms. */
export const HOLD_MS = 900;
export const TRAVEL_MS = 300;
export const REST_MS = 250;
export const ARM_MS = 400;
export const UNDO_MS = 6000;

/** `motion` normally, `FADE` when the user asked for reduced motion. */
export function pick(reduced: boolean | null, motion: Transition): Transition {
  return reduced ? FADE : motion;
}
