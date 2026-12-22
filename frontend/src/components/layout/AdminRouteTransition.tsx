import { useLayoutEffect, type ReactNode } from "react";

import { useAnimate, useReducedMotion } from "motion/react";
import { useLocation, useNavigationType } from "react-router-dom";

import { calm, FADE, PAGE_START_OPACITY, SLIDE_PX } from "@/components/admin/workspace/adminMotion";

import { routeDirection, travelFrom } from "./routeDirection";

// Module-level on purpose: the shell re-keys <main> when the page family
// changes (home to job), which remounts this component, so the previous path
// has to outlive it.
let lastPath: string | null = null;
let lastIdx = 0;

/** React Router numbers its history entries in `history.state.idx`. */
function historyIdx(): number {
  return (window.history.state as { idx?: number } | null)?.idx ?? 0;
}

/** The new page starts at PAGE_START_OPACITY (never blank) and settles in about 200 ms. */
const PAGE_SWITCH = calm(0.2);

/**
 * Wraps the admin content area. On a route change it cross-fades the new
 * content in with a few px of travel in the reading direction (RTL: forward,
 * i.e. every navigation but Back and the explicit up-links, enters from the left edge; those reverse it). Every
 * admin navigation (sidebar, home to job, job to job through the switcher)
 * gets the same short transition. It runs on the existing element (no re-key),
 * so no page remounts or refetches, never blocks input, and never starts from
 * a blank frame. Only this content moves; header and sidebar stay.
 */
export default function AdminRouteTransition({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  const { pathname, state } = useLocation();
  const [scope, animate] = useAnimate<HTMLDivElement>();
  const reduce = useReducedMotion();
  const navType = useNavigationType();

  useLayoutEffect(() => {
    const from = lastPath ?? pathname;
    lastPath = pathname;
    const idx = { from: lastIdx, to: historyIdx() };
    lastIdx = idx.to;
    if (from === pathname || !scope.current) return;
    const x = reduce ? 0 : travelFrom(routeDirection(navType, idx, state), SLIDE_PX);
    animate(scope.current, { opacity: [PAGE_START_OPACITY, 1], x: [x, 0] }, reduce ? FADE : PAGE_SWITCH);
  }, [pathname, animate, scope, reduce, navType, state]);

  return (
    <div ref={scope} className={className}>
      {children}
    </div>
  );
}
