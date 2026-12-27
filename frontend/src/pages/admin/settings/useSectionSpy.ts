import { useCallback, useEffect, useRef, useState } from "react";

import { useReducedMotion } from "motion/react";

import { currentSection, sectionFromHash } from "./settingsSections";

/** A section counts as being read once its top passes this far down the viewport. */
const READ_LINE_PX = 140;
/** Slack for "scrolled to the end" (sub-pixel scroll positions). */
const END_SLACK_PX = 2;
/** After a click, scrolling is the page moving to the chosen section: don't let it pick another. */
const CLICK_HOLD_MS = 900;
/** The longest a hash link keeps its section at the top while the cards above it load. */
const HASH_SETTLE_CAP_MS = 5000;
/** After the last correcting scroll, its own scroll events are not the reader's. */
const SETTLED_GRACE_MS = 200;
/** A card still loading its data says so (`aria-busy` on its placeholder). */
const LOADING_SELECTOR = '[aria-busy="true"]';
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
  // it down, so the scroll is applied again as the cards change (size or content) until none is
  // loading, the reader scrolls, or HASH_SETTLE_CAP_MS passes. Until then the hash's section stays
  // the current one. Then the section takes focus, as an index link's does, so Tab continues
  // inside it rather than from the page title (which the route focused on mount).
  useEffect(() => {
    const fromHash = sectionFromHash(window.location.hash);
    const target = fromHash ? document.getElementById(fromHash) : null;
    if (!target) return;
    const column = target.parentElement;
    holdUntil.current = Date.now() + HASH_SETTLE_CAP_MS;
    let done = false;
    const toTarget = () => target.scrollIntoView({ block: "start" });
    const loading = () => Boolean(column?.querySelector(LOADING_SELECTOR));

    const finish = (byReader: boolean) => {
      if (done) return;
      done = true;
      resize?.disconnect();
      mutations?.disconnect();
      window.clearTimeout(cap);
      window.cancelAnimationFrame(first);
      READER_SCROLL_EVENTS.forEach((type) => window.removeEventListener(type, onReader, true));
      if (!byReader) toTarget();
      // The last programmatic scroll's events must not move the index; the reader's must.
      holdUntil.current = byReader ? 0 : Date.now() + SETTLED_GRACE_MS;
      target.focus({ preventScroll: true });
    };
    const follow = () => {
      if (done) return;
      toTarget();
      if (!loading()) finish(false);
    };
    // The reader took over (a Tab included): stop moving the page; the index follows the scroll again.
    const onReader = () => finish(true);

    const resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(follow);
    const mutations = typeof MutationObserver === "undefined" ? null : new MutationObserver(follow);
    if (column) {
      resize?.observe(column);
      mutations?.observe(column, { subtree: true, childList: true, attributes: true, attributeFilter: ["aria-busy"] });
    }
    toTarget();
    // Nothing to wait for (data already there): settle after the first paint.
    const first = window.requestAnimationFrame(follow);
    const cap = window.setTimeout(() => finish(false), HASH_SETTLE_CAP_MS);
    READER_SCROLL_EVENTS.forEach((type) =>
      window.addEventListener(type, onReader, { capture: true, passive: true }),
    );
    return () => {
      done = true;
      resize?.disconnect();
      mutations?.disconnect();
      window.clearTimeout(cap);
      window.cancelAnimationFrame(first);
      READER_SCROLL_EVENTS.forEach((type) => window.removeEventListener(type, onReader, true));
    };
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
