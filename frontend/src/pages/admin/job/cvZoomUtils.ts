// Zoom of the CV sheet: the levels, the canvas-size cap and the stored level. Pure, so it is tested
// without pdf.js or a DOM (see __tests__/cvZoomUtils.test.ts).

/** 1 is "fit width": the page as wide as the pane. */
export const ZOOM_FIT = 1;
export const ZOOM_MAX = 3;
export const ZOOM_STEP = 0.25;
/** The levels the buttons step through: 100%, 125%, …, 300%. */
export const ZOOM_LEVELS: readonly number[] = Array.from(
  { length: Math.round((ZOOM_MAX - ZOOM_FIT) / ZOOM_STEP) + 1 },
  (_, i) => ZOOM_FIT + i * ZOOM_STEP,
);
/** A pinch ends on a whole 5%, so the level reads "135%", not "134.72%". */
const PINCH_ROUND = 0.05;
const EPSILON = 1e-6;
const PERCENT = 100;

/**
 * Browsers refuse to draw a canvas past these sizes (an empty or black page, no error): about 16k px
 * on a side in Safari (Chromium allows 32k), and 2^28 px in area (Chromium, Firefox). With these two
 * the side binds first for any page shape; the area cap is kept for a lower limit set later.
 */
export const MAX_CANVAS_SIDE = 16_384;
export const MAX_CANVAS_AREA = 268_435_456;
/**
 * A memory budget well inside those limits: 2^25 px (~134 MB) a page canvas, as pdf.js's own viewer
 * caps it (`maxCanvasPixels`). It binds only at the far end (devicePixelRatio 3 at 300%: ~0.7x as
 * sharp); dpr 2 at 300% stays exact.
 */
export const MAX_CANVAS_PIXELS = 33_554_432; // 2^25
/**
 * The phone reader's budget: 5,242,880 px (~21 MB) a page canvas, pdf.js's own cap on iOS and Android
 * (iOS Safari refuses a canvas past 16.7M px and kills a tab whose canvases pass ~384 MB in all). At fit
 * width a phone page is 1.2-2M px, so it binds only when zoomed in: at 300% on a 3x screen the text is
 * drawn at ~1.6 device px per CSS px, still sharper than a 1x screen.
 */
export const PHONE_MAX_CANVAS_PIXELS = 5_242_880;
/** The reader's ceiling: iOS Safari refuses a canvas past 2^24 px (16.7M; an empty page, no error). */
export const READER_MAX_CANVAS_PIXELS = 16_777_216;
/** A page's canvas may hold this many screens' worth of device pixels. */
const READER_SCREENS_PER_PAGE = 2;

/**
 * The full-screen reader's budget for one page's canvas: two screens' worth of device pixels, never
 * less than the phone budget and never past iOS's canvas limit. A phone gets the phone budget (pdf.js's
 * own mobile cap); a large touch screen gets more, so zooming in on an iPad stays sharp: 1024x1366 at
 * dpr 2 is ~11.2M px (~45 MB a page): at 300% that draws ~0.9 device px per CSS px, where the phone
 * budget gave 0.65, and 200% stays sharper than a 1x screen. Only the pages near the view hold a canvas (PdfSheet), so this bounds a few pages, not ten.
 */
export function readerPixelBudget({ width, height, dpr }: { width: number; height: number; dpr: number }): number {
  const screens = Math.round(width * height * dpr * dpr * READER_SCREENS_PER_PAGE);
  return Math.min(READER_MAX_CANVAS_PIXELS, Math.max(PHONE_MAX_CANVAS_PIXELS, screens));
}

export function clampZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return ZOOM_FIT;
  return Math.min(ZOOM_MAX, Math.max(ZOOM_FIT, zoom));
}

/** The next level up (`1`) or down (`-1`). A level between steps (after a pinch) moves to the nearest step that way. */
export function stepZoom(zoom: number, direction: 1 | -1): number {
  if (direction === 1)
    return ZOOM_LEVELS.find((level) => level > zoom + EPSILON) ?? ZOOM_MAX;
  return [...ZOOM_LEVELS].reverse().find((level) => level < zoom - EPSILON) ?? ZOOM_FIT;
}

/** The level a pinch ends on: the level it started from times the spread of the fingers, clamped and rounded. */
export function pinchZoom(startZoom: number, ratio: number): number {
  return clampZoom(
    Math.round(clampZoom(startZoom * ratio) / PINCH_ROUND) * PINCH_ROUND,
  );
}

/** "125%". */
export function formatZoom(zoom: number): string {
  return `${Math.round(zoom * PERCENT)}%`;
}

/**
 * The pdf.js scale to draw a page at: as wide as the pane times the zoom, in device pixels, so the text
 * is sharp at every level (the bitmap is never stretched by CSS). Lowered only as far as needed to keep
 * the canvas inside the browser's limits and the memory budget; below them it is exact.
 */
export function renderScale({
  pageWidth,
  pageHeight,
  paneWidth,
  zoom,
  dpr,
  maxSide = MAX_CANVAS_SIDE,
  maxArea = MAX_CANVAS_AREA,
  maxPixels = MAX_CANVAS_PIXELS,
}: {
  /** The page at scale 1 (PDF points). */
  pageWidth: number;
  pageHeight: number;
  /** CSS px: the width the page has at "fit width". */
  paneWidth: number;
  zoom: number;
  dpr: number;
  maxSide?: number;
  maxArea?: number;
  maxPixels?: number;
}): number {
  if (pageWidth <= 0 || pageHeight <= 0) return 0;
  const wanted = (paneWidth / pageWidth) * zoom * dpr;
  const bySide = maxSide / Math.max(pageWidth, pageHeight);
  const byArea = Math.sqrt(Math.min(maxArea, maxPixels) / (pageWidth * pageHeight));
  return Math.min(wanted, bySide, byArea);
}

/**
 * How far a pane is scrolled from its inline start (the right edge in Hebrew), from its `scrollLeft`.
 * In RTL, scrollLeft runs from 0 at the right edge to negative values (Chromium, Firefox and Safari).
 */
export function startOf(scrollLeft: number, rtl: boolean): number {
  return rtl ? 0 - scrollLeft : scrollLeft; // 0 - x, not -x: no -0 at the edge
}

/** The `scrollLeft` that puts a pane `start` px from its inline start: the inverse of `startOf`. */
export function scrollLeftFor(start: number, rtl: boolean): number {
  return rtl ? 0 - start : start;
}

/**
 * Where a CV's lines begin, as a distance from the pane's inline start (feed it to `scrollLeftFor`):
 * 0 when the CV reads the pane's way, the far edge (`overflow` = scrollWidth − clientWidth) otherwise.
 */
export function readingStart({
  docDir,
  paneRtl,
  overflow,
}: {
  docDir: "ltr" | "rtl";
  paneRtl: boolean;
  overflow: number;
}): number {
  return (docDir === "rtl") === paneRtl ? 0 : Math.max(0, overflow);
}

/**
 * Where to scroll after the content grew by `factor`, so the point at the centre of the pane stays there.
 * `start` is the distance scrolled from the inline start (the right edge in Hebrew), `top` from the top.
 * The browser clamps the result to the scrollable range.
 */
export function anchorScroll(
  {
    start,
    top,
    width,
    height,
  }: { start: number; top: number; width: number; height: number },
  factor: number,
): { start: number; top: number } {
  return {
    start: Math.max(0, (start + width / 2) * factor - width / 2),
    top: Math.max(0, (top + height / 2) * factor - height / 2),
  };
}

const STORAGE_KEY = "rs:admin:cv-zoom";

/** The level the last CV was read at (fit when none, or when storage is blocked). */
export function readStoredZoom(
  storage: Pick<Storage, "getItem"> | undefined = globalThis.localStorage,
): number {
  try {
    const raw = storage?.getItem(STORAGE_KEY);
    return raw ? clampZoom(Number(raw)) : ZOOM_FIT;
  } catch {
    return ZOOM_FIT;
  }
}

/** Remembers the level for the next candidate. Storage may be full or blocked: then the level is just not kept. */
export function storeZoom(
  zoom: number,
  storage: Pick<Storage, "setItem"> | undefined = globalThis.localStorage,
): void {
  try {
    storage?.setItem(STORAGE_KEY, String(zoom));
  } catch {
    // Private mode or a blocked storage: the zoom still works, it is only forgotten.
  }
}
