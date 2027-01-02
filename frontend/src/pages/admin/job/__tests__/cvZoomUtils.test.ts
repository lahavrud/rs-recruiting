import { describe, expect, it, vi } from "vitest";

import {
  MAX_CANVAS_AREA,
  MAX_CANVAS_PIXELS,
  MAX_CANVAS_SIDE,
  PHONE_MAX_CANVAS_PIXELS,
  READER_MAX_CANVAS_PIXELS,
  ZOOM_FIT,
  ZOOM_LEVELS,
  ZOOM_MAX,
  anchorScroll,
  readerPixelBudget,
  clampZoom,
  formatZoom,
  pinchZoom,
  readStoredZoom,
  readingStart,
  renderScale,
  scrollLeftFor,
  startOf,
  stepZoom,
  storeZoom,
} from "../cvZoomUtils";

describe("zoom levels", () => {
  it("steps by 25% from fit (100%) to 300%", () => {
    expect(ZOOM_LEVELS).toEqual([1, 1.25, 1.5, 1.75, 2, 2.25, 2.5, 2.75, 3]);
  });

  it("steps up and down, and stops at both ends", () => {
    expect(stepZoom(1, 1)).toBe(1.25);
    expect(stepZoom(1.25, -1)).toBe(1);
    expect(stepZoom(ZOOM_MAX, 1)).toBe(ZOOM_MAX);
    expect(stepZoom(ZOOM_FIT, -1)).toBe(ZOOM_FIT);
  });

  it("moves a level between steps (after a pinch) to the nearest step that way", () => {
    expect(stepZoom(1.35, 1)).toBe(1.5);
    expect(stepZoom(1.35, -1)).toBe(1.25);
  });

  it("clamps to fit..300%, and treats garbage as fit", () => {
    expect(clampZoom(0.5)).toBe(ZOOM_FIT);
    expect(clampZoom(9)).toBe(ZOOM_MAX);
    expect(clampZoom(Number.NaN)).toBe(ZOOM_FIT);
    expect(clampZoom(Number.POSITIVE_INFINITY)).toBe(ZOOM_FIT);
  });

  it("ends a pinch on a whole 5%, within the range", () => {
    expect(pinchZoom(1, 1.37)).toBeCloseTo(1.35);
    expect(pinchZoom(2, 0.2)).toBe(ZOOM_FIT);
    expect(pinchZoom(2, 5)).toBe(ZOOM_MAX);
  });

  it("formats the level as a whole percent", () => {
    expect(formatZoom(1)).toBe("100%");
    expect(formatZoom(1.25)).toBe("125%");
    expect(formatZoom(1.35)).toBe("135%");
  });
});

describe("renderScale", () => {
  const a4 = { pageWidth: 595, pageHeight: 842 };

  it("is the fit scale times the zoom times the device pixel ratio", () => {
    expect(renderScale({ ...a4, paneWidth: 595, zoom: 1, dpr: 1 })).toBe(1);
    expect(renderScale({ ...a4, paneWidth: 800, zoom: 2.5, dpr: 2 })).toBeCloseTo((800 / 595) * 2.5 * 2);
  });

  it("is never lowered while the canvas fits the limits: the widest pane (768px) at 300% and dpr 2 is exact", () => {
    const scale = renderScale({ ...a4, paneWidth: 768, zoom: 3, dpr: 2 });
    expect(scale).toBeCloseTo((768 / 595) * 3 * 2);
    expect(595 * scale * 842 * scale).toBeLessThan(MAX_CANVAS_PIXELS);
  });

  it("keeps a page canvas inside the 2^25 px memory budget (dpr 3 at 300%: ~0.7x as sharp)", () => {
    const wanted = (768 / 595) * 3 * 3;
    const scale = renderScale({ ...a4, paneWidth: 768, zoom: 3, dpr: 3 });
    expect(Math.floor(595 * scale) * Math.floor(842 * scale)).toBeLessThanOrEqual(MAX_CANVAS_PIXELS);
    expect(595 * scale * 842 * scale).toBeCloseTo(MAX_CANVAS_PIXELS, -3);
    expect(scale / wanted).toBeGreaterThan(0.6);
    expect(scale / wanted).toBeLessThan(0.8);
  });

  it("caps the longer side at the browser's limit", () => {
    // Without the memory budget, so the side limit is the one that binds.
    const scale = renderScale({ ...a4, paneWidth: 2000, zoom: 3, dpr: 3, maxPixels: Number.POSITIVE_INFINITY });
    expect(Math.floor(842 * scale)).toBeLessThanOrEqual(MAX_CANVAS_SIDE);
    expect(842 * scale).toBeCloseTo(MAX_CANVAS_SIDE);
  });

  it("caps the area when the area limit binds before the side", () => {
    const limits = { maxSide: MAX_CANVAS_SIDE, maxArea: 4096 * 4096 };
    const scale = renderScale({ ...a4, paneWidth: 1200, zoom: 3, dpr: 2, ...limits });
    expect(Math.floor(595 * scale) * Math.floor(842 * scale)).toBeLessThanOrEqual(limits.maxArea);
    expect(595 * scale * 842 * scale).toBeCloseTo(limits.maxArea, -2);
  });

  it("keeps a page at the default limits inside both of them", () => {
    const scale = renderScale({ ...a4, paneWidth: 4000, zoom: 3, dpr: 3 });
    expect(Math.floor(842 * scale)).toBeLessThanOrEqual(MAX_CANVAS_SIDE);
    expect(Math.floor(595 * scale) * Math.floor(842 * scale)).toBeLessThanOrEqual(MAX_CANVAS_AREA);
  });

  it("on a phone, is exact at fit width and stays inside the phone budget when zoomed", () => {
    // A 400px phone at dpr 3: fit is ~1.2M px a page, well inside; 300% would be ~10.6M px.
    const phone = { ...a4, paneWidth: 400, dpr: 3, maxPixels: PHONE_MAX_CANVAS_PIXELS };
    expect(renderScale({ ...phone, zoom: 1 })).toBeCloseTo((400 / 595) * 3);
    const zoomed = renderScale({ ...phone, zoom: 3 });
    expect(Math.floor(595 * zoomed) * Math.floor(842 * zoomed)).toBeLessThanOrEqual(PHONE_MAX_CANVAS_PIXELS);
    // still drawn at ~1.6 device px per CSS px: sharper than a 1x screen
    expect(zoomed / ((400 / 595) * 3)).toBeGreaterThan(1.5);
  });

  it("draws nothing for a page with no size", () => {
    expect(renderScale({ pageWidth: 0, pageHeight: 0, paneWidth: 800, zoom: 1, dpr: 1 })).toBe(0);
  });
});

describe("startOf / scrollLeftFor", () => {
  it("measures RTL from the right edge, where scrollLeft is 0 and runs negative", () => {
    expect(startOf(0, true)).toBe(0);
    expect(startOf(-300, true)).toBe(300);
    expect(scrollLeftFor(300, true)).toBe(-300);
  });

  it("measures LTR from the left edge", () => {
    expect(startOf(300, false)).toBe(300);
    expect(scrollLeftFor(300, false)).toBe(300);
  });

  it("are each other's inverse", () => {
    for (const rtl of [true, false]) expect(startOf(scrollLeftFor(123, rtl), rtl)).toBe(123);
  });
});

describe("readingStart", () => {
  const overflow = 600; // a 1200px sheet in a 600px pane

  it("puts an English CV at the left edge of the RTL app's pane", () => {
    const start = readingStart({ docDir: "ltr", paneRtl: true, overflow });
    expect(start).toBe(600);
    expect(scrollLeftFor(start, true)).toBe(-600); // RTL scrollLeft: the far left
  });

  it("puts a Hebrew CV at the right edge, where the RTL pane starts", () => {
    const start = readingStart({ docDir: "rtl", paneRtl: true, overflow });
    expect(start).toBe(0);
    expect(scrollLeftFor(start, true)).toBe(0);
  });

  it("mirrors in an LTR pane", () => {
    expect(scrollLeftFor(readingStart({ docDir: "ltr", paneRtl: false, overflow }), false)).toBe(0);
    expect(scrollLeftFor(readingStart({ docDir: "rtl", paneRtl: false, overflow }), false)).toBe(600);
  });

  it("is 0 when nothing overflows", () => {
    expect(readingStart({ docDir: "ltr", paneRtl: true, overflow: 0 })).toBe(0);
  });
});

describe("anchorScroll", () => {
  it("keeps the point at the pane's centre in place when the content grows", () => {
    const pane = { width: 800, height: 600 };
    // At fit, top of the page: the centre point is 400 from the start edge and 300 down.
    const next = anchorScroll({ start: 0, top: 0, ...pane }, 2);
    expect(next).toEqual({ start: 400, top: 300 });
    // and back: the same point returns to the start
    expect(anchorScroll({ ...next, ...pane }, 0.5)).toEqual({ start: 0, top: 0 });
  });

  it("never asks for a negative scroll", () => {
    expect(anchorScroll({ start: 10, top: 10, width: 800, height: 600 }, 0.5)).toEqual({ start: 0, top: 0 });
  });
});

describe("the stored level", () => {
  it("reads back what was stored, clamped", () => {
    const data = new Map<string, string>();
    const storage = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
    expect(readStoredZoom(storage)).toBe(ZOOM_FIT);
    storeZoom(1.75, storage);
    expect(readStoredZoom(storage)).toBe(1.75);
    data.set([...data.keys()][0], "7");
    expect(readStoredZoom(storage)).toBe(ZOOM_MAX);
    data.set([...data.keys()][0], "nonsense");
    expect(readStoredZoom(storage)).toBe(ZOOM_FIT);
  });

  it("falls back to fit, and does not throw, when storage throws (private mode, quota)", () => {
    const throwing = {
      getItem: vi.fn(() => {
        throw new DOMException("denied", "SecurityError");
      }),
      setItem: vi.fn(() => {
        throw new DOMException("full", "QuotaExceededError");
      }),
    };
    expect(readStoredZoom(throwing)).toBe(ZOOM_FIT);
    expect(() => storeZoom(2, throwing)).not.toThrow();
    expect(throwing.setItem).toHaveBeenCalled();
  });
});

describe("readerPixelBudget", () => {
  const a4 = { pageWidth: 595, pageHeight: 842 };

  it("is the phone budget on a phone", () => {
    expect(readerPixelBudget({ width: 400, height: 900, dpr: 2 })).toBe(PHONE_MAX_CANVAS_PIXELS);
    expect(readerPixelBudget({ width: 360, height: 780, dpr: 3 })).toBe(PHONE_MAX_CANVAS_PIXELS);
  });

  it("grows with a large touch screen, so an iPad zoomed in stays sharper than the phone budget drew it", () => {
    const ipad = readerPixelBudget({ width: 1024, height: 1366, dpr: 2 });
    expect(ipad).toBe(Math.round(1024 * 1366 * 4 * 2));
    const at300 = renderScale({ ...a4, paneWidth: 1024, zoom: 3, dpr: 2, maxPixels: ipad });
    const cssScale = (1024 / 595) * 3;
    expect(at300 / cssScale).toBeGreaterThan(0.9); // device px per CSS px; the phone budget gave 0.65
    const at200 = renderScale({ ...a4, paneWidth: 1024, zoom: 2, dpr: 2, maxPixels: ipad });
    expect(at200 / ((1024 / 595) * 2)).toBeGreaterThan(1.3);
  });

  it("never passes iOS's canvas limit", () => {
    expect(readerPixelBudget({ width: 2560, height: 1600, dpr: 2 })).toBe(READER_MAX_CANVAS_PIXELS);
  });
});
