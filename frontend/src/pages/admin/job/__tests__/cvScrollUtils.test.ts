import { describe, expect, it, vi } from "vitest";

import { NO_EDGES, pageScrollTop, paneEdges, sameEdges, stepPage, takeScrollCue } from "../cvScrollUtils";

const pane = { scrollHeight: 2000, clientHeight: 600, scrollWidth: 800, clientWidth: 800, clientLeft: 0, start: 0 };

describe("paneEdges", () => {
  it("has more below until the end is reached", () => {
    expect(paneEdges({ ...pane, scrollTop: 0 }).below).toBe(true);
    expect(paneEdges({ ...pane, scrollTop: 1398 }).below).toBe(true);
    expect(paneEdges({ ...pane, scrollTop: 1400 }).below).toBe(false);
    // a sub-pixel short of the end counts as the end
    expect(paneEdges({ ...pane, scrollTop: 1399.5 }).below).toBe(false);
  });

  it("has nothing beyond the sides at fit width", () => {
    const e = paneEdges({ ...pane, scrollTop: 0 });
    expect([e.start, e.end]).toEqual([false, false]);
  });

  it("has more toward the end when zoomed at the start, and toward both sides in the middle", () => {
    const zoomed = { ...pane, scrollTop: 0, scrollWidth: 2000 };
    expect(paneEdges({ ...zoomed, start: 0 })).toMatchObject({ start: false, end: true });
    expect(paneEdges({ ...zoomed, start: 600 })).toMatchObject({ start: true, end: true });
    expect(paneEdges({ ...zoomed, start: 1200 })).toMatchObject({ start: true, end: false });
  });

  it("covers the visible area only (a left scrollbar in RTL moves it right)", () => {
    expect(paneEdges({ ...pane, scrollTop: 0, clientLeft: 8, clientWidth: 792 })).toMatchObject({ left: 8, width: 792, height: 600 });
  });

  it("compares by value", () => {
    expect(sameEdges(NO_EDGES, { ...NO_EDGES })).toBe(true);
    expect(sameEdges(NO_EDGES, { ...NO_EDGES, below: true })).toBe(false);
  });
});

describe("takeScrollCue", () => {
  it("is true once per session", () => {
    const data = new Map<string, string>();
    const storage = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
    expect(takeScrollCue(storage)).toBe(true);
    expect(takeScrollCue(storage)).toBe(false);
  });

  it("gives no cue when storage throws", () => {
    const throwing = {
      getItem: vi.fn(() => {
        throw new DOMException("denied", "SecurityError");
      }),
      setItem: vi.fn(),
    };
    expect(takeScrollCue(throwing)).toBe(false);
  });
});

describe("stepPage", () => {
  it("moves one page either way", () => {
    expect(stepPage(2, 5, 1)).toBe(3);
    expect(stepPage(2, 5, -1)).toBe(1);
  });

  it("never goes past the first or the last page", () => {
    expect(stepPage(1, 5, -1)).toBe(1);
    expect(stepPage(5, 5, 1)).toBe(5);
    expect(stepPage(1, 1, 1)).toBe(1);
  });
});

describe("pageScrollTop", () => {
  it("scrolls by how far the page's top is from the pane's top", () => {
    expect(pageScrollTop({ pageTop: 900, paneTop: 100, scrollTop: 0 })).toBe(800);
    // a page above the visible area: scroll back up to it
    expect(pageScrollTop({ pageTop: -700, paneTop: 100, scrollTop: 1600 })).toBe(800);
  });

  it("never asks for a negative scroll", () => {
    expect(pageScrollTop({ pageTop: -50, paneTop: 100, scrollTop: 0 })).toBe(0);
  });
});
