// What the CV pane shows so a reader can tell there is more to scroll to. Pure, so it is tested
// without a DOM (see __tests__/cvScrollUtils.test.ts).

/** Sub-pixel scroll positions (zoom, fractional DPR) never quite reach the end. */
const END_SLACK_PX = 1;

/** Which edges of the pane have more CV beyond them, and the pane's visible area (without its scrollbars). */
export interface PaneEdges {
  below: boolean;
  /** More toward the inline start (the right in Hebrew) / the inline end. */
  start: boolean;
  end: boolean;
  left: number;
  width: number;
  height: number;
}

export const NO_EDGES: PaneEdges = {
  below: false,
  start: false,
  end: false,
  left: 0,
  width: 0,
  height: 0,
};

export function paneEdges({
  scrollTop,
  scrollHeight,
  clientHeight,
  start,
  scrollWidth,
  clientWidth,
  clientLeft,
}: {
  scrollTop: number;
  scrollHeight: number;
  clientHeight: number;
  /** Distance scrolled from the inline start. */
  start: number;
  scrollWidth: number;
  clientWidth: number;
  /** Where the visible area begins: a scrollbar on the left (RTL) pushes it right. */
  clientLeft: number;
}): PaneEdges {
  return {
    below: scrollTop + clientHeight < scrollHeight - END_SLACK_PX,
    start: start > END_SLACK_PX,
    end: start + clientWidth < scrollWidth - END_SLACK_PX,
    left: clientLeft,
    width: clientWidth,
    height: clientHeight,
  };
}

export function sameEdges(a: PaneEdges, b: PaneEdges): boolean {
  return (Object.keys(a) as (keyof PaneEdges)[]).every((k) => a[k] === b[k]);
}

const CUE_KEY = "rs:admin:cv-scroll-cue";

/**
 * True the first time it is asked in a browser session (the first CV that overflows gets the scroll
 * cue), false after. Storage that throws counts as "already shown": no cue rather than one on every CV.
 */
export function takeScrollCue(
  storage: Pick<Storage, "getItem" | "setItem"> | undefined = globalThis.sessionStorage,
): boolean {
  try {
    if (!storage || storage.getItem(CUE_KEY)) return false;
    storage.setItem(CUE_KEY, "1");
    return true;
  } catch {
    return false;
  }
}

/** The page a "previous" (-1) or "next" (1) press goes to: one away, never past the first or last. */
export function stepPage(page: number, pages: number, delta: 1 | -1): number {
  return Math.min(Math.max(1, pages), Math.max(1, page + delta));
}

/**
 * The `scrollTop` that puts a page's top edge at the top of the pane, from where both are on screen
 * now (`getBoundingClientRect().top`) and how far the pane is scrolled. Never negative.
 */
export function pageScrollTop({ pageTop, paneTop, scrollTop }: { pageTop: number; paneTop: number; scrollTop: number }): number {
  return Math.max(0, scrollTop + pageTop - paneTop);
}
