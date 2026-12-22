import { useReducedMotion, type Transition } from "motion/react";

/**
 * The one motion vocabulary of the app (layer 1). Motion answers an action:
 * nothing on load beyond one entrance, nothing idle. Springs are critically
 * damped (nothing bounces); every preset has a reduced-motion form through
 * `pick` (or `useMotion().t`). Durations are perceived time. Feature timings
 * (the job page's approve sequence, the undo window) live with their feature.
 */

/** The default spring: short moves, counts, rows, route slide (ζ ≈ 0.93, ~250 ms). */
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

/** Role presets. */
/** A candidate swapped for another on the desk. */
export const SWAP = calm(0.28);
/** A disclosure opening, the CV expanding. */
export const OPEN = calm(0.28);
/** A small shift (reduced motion: none). */
export const NUDGE = calm(0.22);
/** A button settling into its confirmed state, a flyer landing. */
export const SETTLE = calm(0.26);
/** The ✓ stroke drawing in (reduced motion: instant). */
export const CHECK_DRAW = calm(0.28);
/** A tooltip, popover, menu or dialog appearing: opacity, 4 px of travel or .98 scale. */
export const ENTER = calm(0.18);
/** Reduced motion's entrance: opacity only. */
export const ENTER_REDUCED: Transition = { duration: FADE_S };
/** A sheet sliding in from its edge (x from `directional()`). */
export const SHEET = calm(0.28);
/** A toast coming and going (8 px of travel). */
export const TOAST = calm(0.22);

/** The role presets by name, for code that picks one by role and for the tests. */
export const ROLE_PRESETS = {
  swap: SWAP,
  open: OPEN,
  nudge: NUDGE,
  settle: SETTLE,
  checkDraw: CHECK_DRAW,
  enter: ENTER,
  sheet: SHEET,
  toast: TOAST,
} as const satisfies Record<string, Transition>;
export type RolePreset = keyof typeof ROLE_PRESETS;

/** A page that replaces another starts this opaque, never from a blank frame. */
export const PAGE_START_OPACITY = 0.3;

/** Distances (px) and durations (s). */
export const SLIDE_PX = 8;
export const ROLL_PX = 10;
export const ENTER_PX = 4;
export const TOAST_PX = 8;
export const PAGE_OUT_S = 0.1;
export const PAGE_IN_S = 0.2;
export const LIFT_FADE_S = 0.15;
export const GLIDE_DELAY_S = 0.2;
export const PRESS_DIM_S = 0.12;
export const LABEL_FADE_S = 0.16;

/** `motion` normally, `FADE` when the user asked for reduced motion. */
export function pick(reduced: boolean | null, motion: Transition): Transition {
  return reduced ? FADE : motion;
}

/**
 * The x (px) that content arriving "forward" starts from, relative to where it
 * lands. Forward follows the reading direction: in RTL it travels from the left
 * toward the right, so it starts at `-px`; in LTR at `+px`. Going back, negate it.
 */
export function directional(dir: "ltr" | "rtl", px: number): number {
  return dir === "rtl" ? -px : px;
}

/** The reduced-motion flag and a picker of role presets that honours it. */
export function useMotion(): { reduced: boolean; t: (preset: RolePreset | Transition) => Transition } {
  const reduced = useReducedMotion() ?? false;
  return {
    reduced,
    t: (preset) => pick(reduced, typeof preset === "string" ? ROLE_PRESETS[preset] : preset),
  };
}
