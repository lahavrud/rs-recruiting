import { useCallback, useEffect, useRef, useState } from "react";

import { useReducedMotion } from "motion/react";

import { currentSection, sectionFromHash } from "./settingsSections";

/** A section counts as being read once its top passes this far down the viewport. */
const READ_LINE_PX = 140;
/** Slack for "scrolled to the end" (sub-pixel scroll positions). */
const END_SLACK_PX = 2;
/** After a click, scrolling is the page moving to the chosen section: don't let it pick another. */
const CLICK_HOLD_MS = 900;
/** How long a hash link keeps its section at the top while the cards above it load. */
const HASH_SETTLE_MS = 1500;
/** Input that means the reader is scrolling (programmatic scrolls fire only `scroll`). */
const READER_SCROLL_EVENTS = ["wheel", "touchstart", "keydown", "pointerdown"] as const;

function scrolledToEnd(target: EventTarget | null): boolean {
  const el = target instanceof Element ? target : document.scrollingElement;
  if (!el) return false;
  return el.scrollTop + el.clientHeight >= el.scrollHeight - END_SLACK_PX;
}

/**
 * Which section of the settings page is being read, for the index's indicator, and a way to go to
 * one. The page scrolls inside the admin shell's <main>, so the scroll listener is a capturing one
 * on the document (it hears any scroll container). A hash in the URL (`#password`) opens there.
 */
export function useSectionSpy(ids: readonly string[]) {
  const reduced = useReducedMotion();
  const [active, setActive] = useState(() => sectionFromHash(window.location.hash) ?? ids[0]);
  const holdUntil = useRef(0);

  // A hash link (`#sessions`) opens at its section. The cards above it load after mount and push
  // it down, so the scroll is applied again each time the cards' column changes size, until the
  // reader scrolls or HASH_SETTLE_MS passes; until then the hash's section stays the current one.
  useEffect(() => {
    const fromHash = sectionFromHash(window.location.hash);
    const target = fromHash ? document.getElementById(fromHash) : null;
    if (!target) return;
    const settleUntil = Date.now() + HASH_SETTLE_MS;
    holdUntil.current = settleUntil;
    const toTarget = () => target.scrollIntoView({ block: "start" });
    toTarget();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => {
      if (Date.now() < settleUntil) toTarget();
    });
    if (target.parentElement) observer?.observe(target.parentElement);
    const stop = () => {
      observer?.disconnect();
      window.clearTimeout(timer);
      READER_SCROLL_EVENTS.forEach((type) => window.removeEventListener(type, onReader, true));
    };
    // The reader took over: stop moving the page, and let the index follow the scroll again.
    const onReader = () => {
      holdUntil.current = 0;
      stop();
    };
    const timer = window.setTimeout(stop, HASH_SETTLE_MS);
    READER_SCROLL_EVENTS.forEach((type) =>
      window.addEventListener(type, onReader, { capture: true, passive: true }),
    );
    return stop;
  }, []);

  useEffect(() => {
    function onScroll(e: Event) {
      if (Date.now() < holdUntil.current) return;
      const tops = ids.map((id) => document.getElementById(id)?.getBoundingClientRect().top ?? Infinity);
      setActive(ids[currentSection(tops, READ_LINE_PX, scrolledToEnd(e.target))]);
    }
    document.addEventListener("scroll", onScroll, { capture: true, passive: true });
    return () => document.removeEventListener("scroll", onScroll, { capture: true });
  }, [ids]);

  const select = useCallback(
    (id: string) => {
      holdUntil.current = Date.now() + CLICK_HOLD_MS;
      setActive(id);
      // The address names the section, so a reload or a shared link opens there.
      window.history.replaceState(window.history.state, "", `#${id}`);
      const section = document.getElementById(id);
      section?.scrollIntoView({ block: "start", behavior: reduced ? "auto" : "smooth" });
      // The index link's own anchor move is cancelled (to scroll smoothly), so move focus here:
      // the next Tab then starts inside the chosen section, not back at the top of the page.
      section?.focus({ preventScroll: true });
    },
    [reduced],
  );

  return { active, select };
}
