import { type RefObject, useEffect } from "react";

import { animate, useReducedMotion } from "motion/react";

import { OPEN, SETTLE } from "@/components/admin/workspace/adminMotion";

import { takeScrollCue } from "./cvScrollUtils";

/** How far the pages rise to show what is below, and how long after they fade in. */
const CUE_PX = 24;
const CUE_DELAY_MS = 450;

/**
 * Once per browser session, on the first CV that is taller than its pane: the pages rise ~24px and
 * settle back, so the reader sees there is more below. Not under reduced motion, and not if the reader
 * has already scrolled.
 */
export function useScrollCue({
  ready,
  scroller,
  pages,
  scrolled,
}: {
  ready: boolean;
  scroller: RefObject<HTMLElement | null>;
  pages: RefObject<HTMLElement | null>;
  scrolled: RefObject<{ top: number }>;
}) {
  const reduced = useReducedMotion();
  useEffect(() => {
    const root = scroller.current;
    const host = pages.current;
    if (!ready || reduced || !root || !host || root.scrollHeight <= root.clientHeight)
      return;
    let stopped = false;
    const timer = setTimeout(async () => {
      if (scrolled.current.top > 0 || !takeScrollCue()) return;
      await animate(host, { y: -CUE_PX }, OPEN);
      if (!stopped) await animate(host, { y: 0 }, SETTLE);
    }, CUE_DELAY_MS);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [ready, reduced, scroller, pages, scrolled]);
}
