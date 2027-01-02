import { useEffect, useRef, type RefObject } from "react";

const stop = (e: Event) => {
  e.preventDefault();
  e.stopPropagation();
};

/**
 * Swallow the rest of a press whose pointerdown was stopped: its pointerup, the compatibility
 * mouse events and its click, so the control under it never acts. `onClick` runs on that click.
 * It ends at the click, or when no click is coming: a cancelled pointer (a touch that became a
 * scroll), a key, the next press, or an `auxclick`/`contextmenu` (a button other than the primary
 * one, which makes no click). Left armed, it would swallow a later virtual click (a screen
 * reader's, `el.click()`).
 */
function swallowRestOfPress(onClick?: () => void): void {
  const onClickEvent = (e: MouseEvent) => {
    stop(e);
    done();
    onClick?.();
  };
  const listeners: [string, EventListener][] = [
    ["pointerup", stop],
    ["mousedown", stop],
    ["mouseup", stop],
    ["click", onClickEvent as EventListener],
    ["pointercancel", () => done()],
    ["keydown", () => done()],
    ["auxclick", () => done()],
    ["contextmenu", () => done()],
    // Added while this press's pointerdown is being dispatched, so only a later press ends it.
    ["pointerdown", () => done()],
  ];
  function done() {
    for (const [type, fn] of listeners) document.removeEventListener(type, fn, true);
  }
  for (const [type, fn] of listeners) document.addEventListener(type, fn, true);
}

/**
 * While `open`, a press outside `inside` (the menu and its trigger) only closes the menu: it never
 * reaches what it lands on. A non-modal Radix menu lets the press through, and at 1440 a row menu
 * covers most of the next row's approve button, so a click on the sliver left beside the menu
 * approved a company (an activation email, no confirmation). A modal menu stopped the press, but
 * it set aria-hidden on #root (axe `aria-hidden-focus`), so the press is stopped here instead.
 *
 * The listener sits on `document` in the capture phase, ahead of React's on the root. The target
 * sees no pointerdown (a hold-to-confirm button doesn't start), Radix doesn't count the press as
 * an outside interaction, so focus goes back to the trigger as after Escape, and preventDefault
 * keeps focus where it was. Wheel and touch scrolling are untouched: a mouse closes on its press,
 * a touch on its click, so a touch that turns into a scroll leaves the menu open.
 */
export function useOutsidePressCloses(
  open: boolean,
  inside: readonly RefObject<HTMLElement | null>[],
  close: () => void,
): void {
  const latest = useRef({ inside, close });
  useEffect(() => {
    latest.current = { inside, close };
  });

  useEffect(() => {
    if (!open) return undefined;
    function onPointerDown(e: PointerEvent) {
      const target = e.target;
      if (
        target instanceof Node &&
        latest.current.inside.some((ref) => ref.current?.contains(target))
      )
        return;
      stop(e);
      // Only the primary button makes a click to swallow: a right or middle press (or a second
      // finger) just closes the menu.
      if (e.button !== 0 || !e.isPrimary) {
        latest.current.close();
      } else if (e.pointerType === "touch") {
        swallowRestOfPress(() => latest.current.close());
      } else {
        swallowRestOfPress();
        latest.current.close();
      }
    }
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => document.removeEventListener("pointerdown", onPointerDown, true);
  }, [open]);
}
