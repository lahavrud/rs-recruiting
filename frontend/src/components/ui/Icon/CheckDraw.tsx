import { motion, useReducedMotion } from "motion/react";

import { CHECK_DRAW, INSTANT } from "@/design/motion";

/**
 * The ✓ that draws itself when an action is done (a confirmed button, "rejected ✓"). The one
 * animated glyph: drawn at the weight of the label beside it (a heavier stroke than `Icon`'s 1.5),
 * so it reads as part of the word. Reduced motion: it is simply there.
 */
export default function CheckDraw({ delay = 0 }: { delay?: number }) {
  const reduced = useReducedMotion();
  return (
    <svg viewBox="0 0 18 18" aria-hidden="true" className="size-[17px] shrink-0 fill-none stroke-current stroke-[2.2]" strokeLinecap="round" strokeLinejoin="round">
      <motion.path
        d="M3.5 9.5l3.5 3.5 7.5-8"
        initial={{ pathLength: reduced ? 1 : 0 }}
        animate={{ pathLength: 1 }}
        transition={reduced ? INSTANT : { ...CHECK_DRAW, delay }}
      />
    </svg>
  );
}
