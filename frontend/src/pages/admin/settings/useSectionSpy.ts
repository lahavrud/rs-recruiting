import { useCallback, useEffect, useRef, useState } from "react";

import { useReducedMotion } from "motion/react";

import { currentSection, sectionFromHash } from "./settingsSections";

/** A section counts as being read once its top passes this far down the viewport. */
const READ_LINE_PX = 140;
/** Slack for "scrolled to the end" (sub-pixel scroll positions). */
const END_SLACK_PX = 2;
/** After a click, scrolling is the page moving to the chosen section: don't let it pick another. */
const CLICK_HOLD_MS = 900;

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

  useEffect(() => {
    const fromHash = sectionFromHash(window.location.hash);
    if (fromHash) document.getElementById(fromHash)?.scrollIntoView({ block: "start" });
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
