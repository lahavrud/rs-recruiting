import { useEffect, useRef, type RefObject } from "react";

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** The first control in `root` a Tab would reach. */
export function firstFocusable(root: HTMLElement | null): HTMLElement | null {
  return root?.querySelector<HTMLElement>(FOCUSABLE) ?? null;
}

/**
 * Makes everything outside `keep` inert, walking up from each kept element to <body>: each
 * ancestor's other children go inert. Returns the undo. Elements already inert are left alone.
 */
function inertOthers(keep: HTMLElement[]): () => void {
  const changed: HTMLElement[] = [];
  const holdsKept = (el: Element) => keep.some((k) => el === k || el.contains(k));
  for (const k of keep) {
    for (let node: HTMLElement | null = k; node && node !== document.body; node = node.parentElement) {
      const parent = node.parentElement;
      if (!parent) break;
      for (const sibling of Array.from(parent.children)) {
        if (!(sibling instanceof HTMLElement) || holdsKept(sibling) || sibling.hasAttribute("inert")) continue;
        // Scripts, styles and the like aren't content; leave them be.
        if (["SCRIPT", "STYLE", "LINK", "TEMPLATE"].includes(sibling.tagName)) continue;
        sibling.setAttribute("inert", "");
        changed.push(sibling);
      }
    }
  }
  return () => changed.forEach((el) => el.removeAttribute("inert"));
}

// Frames to keep trying the opening focus (about a quarter second at 60 Hz).
const FOCUS_TRIES = 15;

/**
 * Focuses `el`, retrying on the next frames while it can't take focus yet: a panel that slides
 * in has `visibility` in its transition, and at the transition's first instant it is still
 * hidden, so a focus in the same frame lands nowhere. Returns the cancel.
 */
function focusWhenShown(el: HTMLElement | null): () => void {
  let frame = 0;
  let tries = 0;
  const attempt = () => {
    if (!el) return;
    el.focus();
    if (document.activeElement !== el && ++tries < FOCUS_TRIES) frame = requestAnimationFrame(attempt);
  };
  attempt();
  return () => cancelAnimationFrame(frame);
}

interface Options {
  open: boolean;
  onClose: () => void;
  /**
   * What stays usable while open: the panel first, then anything outside it that closes it
   * (the menu button, the scrim: an inert scrim takes no clicks).
   */
  keep: RefObject<HTMLElement | null>[];
  /** Where focus goes on open. Default: the first control in the first kept element. */
  initialFocus?: () => HTMLElement | null;
  /**
   * A media query at which the overlay no longer exists (its breakpoint). Open there, it closes:
   * otherwise a phone turned sideways would keep the whole page inert behind a hidden panel.
   */
  closeWhen?: string;
}

/**
 * The keyboard contract of a modal overlay built outside the shared `Dialog` (side drawers, the
 * full-screen menus): while `open`, the rest of the page is inert, so Tab stays in it; focus
 * moves into it; Escape closes it; and on close focus returns to the control that had it when
 * it opened (the menu button). Closed, the overlay itself must not be reachable: its component
 * hides it (`inert` or `invisible`).
 */
export function useModalFocus({ open, onClose, keep, initialFocus, closeWhen }: Options): void {
  // Read at open and close without making them effect dependencies (callers pass new ones each render).
  const latest = useRef({ onClose, keep, initialFocus });
  useEffect(() => {
    latest.current = { onClose, keep, initialFocus };
  });

  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const kept = latest.current.keep.map((r) => r.current).filter((el): el is HTMLElement => el != null);
    const undoInert = inertOthers(kept);
    const cancelFocus = focusWhenShown(latest.current.initialFocus?.() ?? firstFocusable(kept[0] ?? null));

    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      e.preventDefault();
      latest.current.onClose();
    }
    document.addEventListener("keydown", onKeyDown);
    const gone = closeWhen ? window.matchMedia?.(closeWhen) : undefined;
    const closeIfGone = () => {
      if (gone?.matches) latest.current.onClose();
    };
    gone?.addEventListener("change", closeIfGone);
    closeIfGone();
    return () => {
      cancelFocus();
      document.removeEventListener("keydown", onKeyDown);
      gone?.removeEventListener("change", closeIfGone);
      undoInert();
      // Back to the opener when focus would be lost (on <body>, or in the panel being hidden);
      // a close that moved focus elsewhere on purpose keeps it there.
      const active = document.activeElement;
      const lost = active == null || active === document.body || kept.some((k) => k.contains(active));
      if (lost && opener?.isConnected) opener.focus();
    };
  }, [open, closeWhen]);
}
