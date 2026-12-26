import { type RefObject, useEffect, useRef } from "react";

/**
 * Calls `onResize` when the pane changes size (a window resize, the sidebar, a scrollbar appearing) or
 * the device pixel ratio changes (the window moved to another monitor, browser zoom), so the pages can
 * be drawn again at the new size. A DPR change does not resize anything in CSS px, so it is watched
 * through a `resolution` media query, re-armed at each new ratio.
 */
export function usePaneResize(
  pane: RefObject<HTMLElement | null>,
  onResize: () => void,
) {
  const latest = useRef(onResize);
  useEffect(() => {
    latest.current = onResize;
  }, [onResize]);

  useEffect(() => {
    const el = pane.current;
    const fire = () => latest.current();
    const observer =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(fire);
    if (el) observer?.observe(el);

    let query: MediaQueryList | null = null;
    const onDpr = () => {
      arm();
      fire();
    };
    function arm() {
      query?.removeEventListener("change", onDpr);
      query =
        typeof window.matchMedia === "function"
          ? window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`)
          : null;
      query?.addEventListener("change", onDpr);
    }
    arm();
    return () => {
      observer?.disconnect();
      query?.removeEventListener("change", onDpr);
    };
  }, [pane]);
}
