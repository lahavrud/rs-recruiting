import { useLayoutEffect, type ReactNode } from "react";

import { useAnimate, useReducedMotion } from "motion/react";
import { useLocation } from "react-router-dom";

const SLIDE_PX = 8;
const SPRING = { type: "spring", stiffness: 420, damping: 38 } as const;
const FADE = { duration: 0.12 } as const;

// Module-level on purpose: the shell re-keys <main> when the page family
// changes (home to job), which remounts this component, so the previous path
// has to outlive it.
let lastPath: string | null = null;

function depth(pathname: string): number {
  return pathname.split("/").filter(Boolean).length;
}

/**
 * Wraps the admin content area. On a route change it cross-fades the new
 * content in with a short slide: deeper routes ("forward", e.g. home to a job)
 * enter from the left edge, which is the direction reading proceeds in RTL;
 * shallower ones ("back") from the right. Same depth is a plain fade. It runs
 * on the existing element (no re-key), so no page remounts or refetches, and
 * it never blocks input. Only this content moves; header and sidebar stay.
 */
export default function AdminRouteTransition({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  const { pathname } = useLocation();
  const [scope, animate] = useAnimate<HTMLDivElement>();
  const reduce = useReducedMotion();

  useLayoutEffect(() => {
    const from = lastPath ?? pathname;
    lastPath = pathname;
    if (from === pathname || !scope.current) return;
    const delta = Math.sign(depth(pathname) - depth(from));
    // RTL: forward enters from the left (negative x), back from the right.
    const x = reduce ? 0 : -delta * SLIDE_PX;
    animate(scope.current, { opacity: [0, 1], x: [x, 0] }, reduce ? FADE : SPRING);
  }, [pathname, animate, scope, reduce]);

  return (
    <div ref={scope} className={className}>
      {children}
    </div>
  );
}
