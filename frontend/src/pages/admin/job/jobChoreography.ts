/**
 * Timings of the job page's approve sequence, in ms. Feature-only, so they live with the
 * feature rather than in the site-wide motion vocabulary (design/motion.ts).
 */
/** How long a pressed action holds its confirmed label before the card moves on. */
export const HOLD_MS = 900;
/** The row's travel to its new stage. */
export const TRAVEL_MS = 300;
/** The pause after it lands, before the next candidate is offered. */
export const REST_MS = 250;
/** A button ignores presses this long after it appears, unless the pointer went down on it. */
export const ARM_MS = 400;
