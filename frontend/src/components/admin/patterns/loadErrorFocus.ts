/**
 * Where focus goes after "נסו שוב" worked. The retry button goes away with the error, and focus
 * would fall to <body> (a keyboard or screen-reader user then starts again from the top). So the
 * error remembers the region it sat in, and once it is gone, while focus is on <body> (or on the
 * region itself, where a dialog's focus trap puts it), focus moves to that region's visible heading
 * or, with none, its first control. The region is the nearest `data-load-region` (for a part of a
 * section that reloads alone, such as a record's history behind its toggle), dialog, section, aside,
 * article or main; a page whose content is swapped whole reloads inside <main>, which stays.
 *
 * Loading can swap the content more than once (a skeleton, then the page), so this keeps watching
 * for a while and puts focus back whenever it falls to <body> again, and stops as soon as the user
 * (or the page itself, such as a title that focuses its h1) has put it somewhere, or presses anywhere:
 * a click outside <main> (the sidebar's empty area, the top bar) leaves focus on <body>, which would
 * otherwise read as fallen and be pulled back. Focus moves without scrolling, so a page the user has
 * scrolled stays where it is.
 */

const REGION = '[data-load-region], [role="dialog"], section, aside, article, main';
const HEADING = "h1, h2, h3";
const FOCUSABLE =
  'input:not([type="hidden"]):not([disabled]), textarea:not([disabled]), select:not([disabled]), button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';
/** Long enough for a slow connection's reload; a frame's check costs next to nothing. */
const WATCH_MS = 10_000;

export function loadRegionOf(el: Element | null): HTMLElement | null {
  return el?.closest<HTMLElement>(REGION) ?? null;
}

function shown(el: HTMLElement): boolean {
  // A skeleton is not content yet; an sr-only heading is not where a sighted user is.
  return (
    el.getClientRects().length > 0 &&
    !el.classList.contains("sr-only") &&
    !el.closest('[aria-busy="true"]')
  );
}

function targetIn(region: HTMLElement): HTMLElement | null {
  const heading = [...region.querySelectorAll<HTMLElement>(HEADING)].find(shown);
  if (heading) return heading;
  return [...region.querySelectorAll<HTMLElement>(FOCUSABLE)].find(shown) ?? null;
}

/** Focus has fallen: to <body>, or to the region's own element (a dialog's focus trap). */
function fallen(region: HTMLElement | null): boolean {
  const active = document.activeElement;
  return (
    active == null || active === document.body || (region != null && active === region)
  );
}

/** Called when a retried error has left the page. */
export function keepFocusAfterRetry(region: HTMLElement | null): void {
  const stopAt = performance.now() + WATCH_MS;
  let placed: HTMLElement | null = null;
  let frame = 0;
  const stop = () => {
    cancelAnimationFrame(frame);
    document.removeEventListener("pointerdown", stop, true);
  };
  // Capture: a press whose handler stops it still means the user chose where to be.
  document.addEventListener("pointerdown", stop, true);
  const step = () => {
    if (performance.now() > stopAt) return stop();
    // Focus is somewhere we didn't put it: the user or the page has taken over.
    if (!fallen(region) && document.activeElement !== placed) return stop();
    if (fallen(region)) {
      const root = region?.isConnected
        ? region
        : document.querySelector<HTMLElement>("main");
      const target = root ? targetIn(root) : null;
      if (target) {
        if (target.matches(HEADING) && !target.hasAttribute("tabindex"))
          target.tabIndex = -1;
        target.focus({ preventScroll: true });
        placed = target;
      }
    }
    frame = requestAnimationFrame(step);
  };
  frame = requestAnimationFrame(step);
}
