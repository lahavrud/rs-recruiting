import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import "@/i18n";
import CvPane from "../components/CvPane";

const { mockGetDocument } = vi.hoisted(() => ({ mockGetDocument: vi.fn() }));
vi.mock("../pdfjsLoader", () => ({ getDocument: mockGetDocument }));

/** The pane is 600px wide and the page 600pt wide, so "fit" is scale 1 (jsdom's devicePixelRatio is 1). */
const PANE_PX = 600;
// jsdom has no layout, so the vertical half of the scroll anchoring on a zoom is untested here
// (`anchorScroll` itself is unit-tested in cvZoomUtils.test.ts); the horizontal half is pinned in
// "a zoomed CV starts where its lines begin", through a mocked scrollWidth.

type TextItems = { str: string; dir: string }[];

interface Render {
  scale: number;
  canvas: HTMLCanvasElement;
  cancel: ReturnType<typeof vi.fn>;
  finish: () => void;
}

/**
 * A PDF (one page by default) whose renders the test finishes by hand (or at once, with `instant`).
 * `cooperativeCancel`: cancel() does not stop the render, which can still finish (pdf.js stops only at
 * its next chunk).
 */
function fakePdf({
  instant = true,
  pages = 1,
  cooperativeCancel = false,
  text,
}: {
  instant?: boolean;
  pages?: number;
  cooperativeCancel?: boolean;
  /** The text layer, or a promise of it: a test can hold the text read open. */
  text?: TextItems | Promise<TextItems>;
} = {}) {
  const renders: Render[] = [];
  const page = {
    getViewport: ({ scale }: { scale: number }) => ({ width: 600 * scale, height: 800 * scale }),
    // Without `text`, no text layer at all (as the older tests): read as rtl, like a scanned CV.
    ...(text ? { getTextContent: () => Promise.resolve(text).then((items) => ({ items })) } : {}),
    render: ({ canvas, viewport }: { canvas: HTMLCanvasElement; viewport: { width: number } }) => {
      let finish!: () => void;
      let fail!: (e: Error) => void;
      const promise = new Promise<void>((resolve, reject) => {
        finish = resolve;
        fail = reject;
      });
      const cancel = vi.fn(() => {
        if (!cooperativeCancel) fail(new Error("RenderingCancelledException"));
      });
      renders.push({ scale: viewport.width / 600, canvas, cancel, finish });
      if (instant) finish();
      return { promise, cancel };
    },
  };
  mockGetDocument.mockReturnValue({ promise: Promise.resolve({ numPages: pages, getPage: () => Promise.resolve(page) }), destroy: vi.fn() });
  return renders;
}

const scales = (renders: Render[]) => renders.map((r) => r.scale);
const level = () => screen.getByRole("status");

/** Every IntersectionObserver the pane makes, so a test can report what is in view. */
let observers: { callback: IntersectionObserverCallback; margin: string; targets: Element[] }[] = [];
class RecordingObserver {
  private entry: (typeof observers)[number];
  constructor(callback: IntersectionObserverCallback, options?: IntersectionObserverInit) {
    this.entry = { callback, margin: options?.rootMargin ?? "", targets: [] };
    observers.push(this.entry);
  }
  observe(el: Element) {
    this.entry.targets.push(el);
  }
  disconnect() {}
  unobserve() {}
}
/** The observer that tracks the page at the pane's middle. */
const pageObserver = () => observers.find((o) => o.margin.startsWith("-49.5%"));
function atMiddle(page: number) {
  const o = pageObserver()!;
  const entries = o.targets.map((target, i) => ({ target, isIntersecting: i === page - 1 }) as IntersectionObserverEntry);
  act(() => o.callback(entries, {} as IntersectionObserver));
}

/** Sizes jsdom does not lay out, set on the pane's scroller. */
function setPane(el: HTMLElement, sizes: Partial<Record<"scrollTop" | "scrollLeft" | "scrollHeight" | "clientHeight" | "scrollWidth", number>>) {
  for (const [k, value] of Object.entries(sizes)) Object.defineProperty(el, k, { value, configurable: true, writable: true });
  fireEvent.scroll(el);
}

beforeEach(() => {
  localStorage.clear();
  observers = [];
  vi.stubGlobal("IntersectionObserver", RecordingObserver);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(PANE_PX);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function renderPane() {
  return render(<CvPane blob={new Blob(["%PDF"])} title="cv" onFail={() => undefined} />);
}

describe("CvPane zoom", () => {
  it("opens at fit width and draws the page at the pane's width", async () => {
    const renders = fakePdf();
    renderPane();
    await waitFor(() => expect(scales(renders)).toEqual([1]));
    expect(level()).toHaveTextContent("100%");
    // At a limit, not `disabled`: a focused button that turns disabled drops focus to <body>.
    expect(screen.getByRole("button", { name: "התאמה לרוחב" })).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByRole("button", { name: "הקטנה" })).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByRole("button", { name: "הגדלה" })).not.toHaveAttribute("aria-disabled");
  });

  it("draws the page again, sharp, at each level the controls ask for", async () => {
    const renders = fakePdf();
    renderPane();
    await waitFor(() => expect(scales(renders)).toEqual([1]));

    fireEvent.click(screen.getByRole("button", { name: "הגדלה" }));
    expect(level()).toHaveTextContent("125%");
    await waitFor(() => expect(scales(renders)).toEqual([1, 1.25]));
    // the canvas holds the new size in device pixels: never a stretched bitmap
    expect(document.querySelector("canvas")).toHaveProperty("width", 750);

    fireEvent.click(screen.getByRole("button", { name: "הקטנה" }));
    await waitFor(() => expect(scales(renders)).toEqual([1, 1.25, 1]));

    fireEvent.click(screen.getByRole("button", { name: "הגדלה" }));
    fireEvent.click(screen.getByRole("button", { name: "הגדלה" }));
    fireEvent.click(screen.getByRole("button", { name: "הגדלה" }));
    // a burst of clicks is drawn once, at the level it ends on
    await waitFor(() => expect(scales(renders)).toEqual([1, 1.25, 1, 1.75]));

    fireEvent.click(screen.getByRole("button", { name: "התאמה לרוחב" }));
    expect(level()).toHaveTextContent("100%");
    await waitFor(() => expect(scales(renders)).toEqual([1, 1.25, 1, 1.75, 1]));
  });

  it("lays the pages out at the zoom's width, so a zoomed sheet scrolls inside the pane", async () => {
    fakePdf();
    renderPane();
    const host = () => document.querySelector("[role=document] > div") as HTMLElement;
    await waitFor(() => expect(host().style.width).toBe("100%"));
    fireEvent.click(screen.getByRole("button", { name: "הגדלה" }));
    fireEvent.click(screen.getByRole("button", { name: "הגדלה" }));
    expect(host().style.width).toBe("150%");
    expect(screen.getByRole("document")).toHaveClass("overflow-auto");
  });

  it("cancels a drawing that a newer level has made stale", async () => {
    const renders = fakePdf({ instant: false });
    renderPane();
    await waitFor(() => expect(renders).toHaveLength(1));
    await act(async () => renders[0].finish());

    fireEvent.click(screen.getByRole("button", { name: "הגדלה" }));
    await waitFor(() => expect(scales(renders)).toEqual([1, 1.25]));
    fireEvent.click(screen.getByRole("button", { name: "הגדלה" }));
    await waitFor(() => expect(scales(renders)).toEqual([1, 1.25, 1.5]));
    expect(renders[1].cancel).toHaveBeenCalled();
    expect(renders[2].cancel).not.toHaveBeenCalled();
  });

  it("stops at 300%", async () => {
    fakePdf();
    renderPane();
    const zoomIn = screen.getByRole("button", { name: "הגדלה" });
    for (let i = 0; i < 12; i++) fireEvent.click(zoomIn);
    expect(level()).toHaveTextContent("300%");
    expect(zoomIn).toHaveAttribute("aria-disabled", "true");
    expect(zoomIn).not.toBeDisabled();
    fireEvent.click(zoomIn); // a no-op at the top level
    expect(level()).toHaveTextContent("300%");
  });

  it("zooms on Ctrl+wheel over the CV, instead of the page", async () => {
    fakePdf();
    renderPane();
    const doc = screen.getByRole("document");
    expect(fireEvent.wheel(doc, { ctrlKey: true, deltaY: -100 })).toBe(false); // default (page zoom) prevented
    expect(level()).toHaveTextContent("125%");
    fireEvent.wheel(doc, { ctrlKey: true, deltaY: 100 });
    expect(level()).toHaveTextContent("100%");
    // a plain wheel scrolls, as before
    expect(fireEvent.wheel(doc, { deltaY: 100 })).toBe(true);
    expect(level()).toHaveTextContent("100%");
  });

  it("starts the wheel count over after a pause or a change of direction", async () => {
    fakePdf();
    renderPane();
    const doc = screen.getByRole("document");
    const wheel = (deltaY: number, at: number) => {
      const e = new WheelEvent("wheel", { deltaY, ctrlKey: true, bubbles: true, cancelable: true });
      Object.defineProperty(e, "timeStamp", { value: at });
      act(() => {
        doc.dispatchEvent(e);
      });
    };
    wheel(-30, 1000);
    wheel(-30, 1100); // 60px in one spin: a step
    expect(level()).toHaveTextContent("125%");
    wheel(-30, 2000);
    wheel(-30, 3000); // 30px, a pause, 30px: not a step
    expect(level()).toHaveTextContent("125%");
    wheel(-40, 4000);
    wheel(30, 4050); // back the other way: counts from zero, not from -40
    wheel(30, 4100);
    expect(level()).toHaveTextContent("100%");
  });

  it("draws the pages again at the new width when the pane is resized", async () => {
    const resized: ResizeObserverCallback[] = [];
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(cb: ResizeObserverCallback) {
          resized.push(cb);
        }
        observe() {}
        disconnect() {}
      },
    );
    const renders = fakePdf();
    renderPane();
    await waitFor(() => expect(scales(renders)).toEqual([1]));
    await act(async () => new Promise((r) => setTimeout(r, 200))); // past the mount's own debounced redraw
    expect(scales(renders)).toEqual([1]);
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(PANE_PX * 1.25);
    act(() => resized.forEach((cb) => cb([], {} as ResizeObserver)));
    await waitFor(() => expect(scales(renders)).toEqual([1, 1.25]));
  });

  it("draws the pages again, sharp, when the device pixel ratio changes (another monitor, browser zoom)", async () => {
    const queries: { query: string; onChange?: () => void }[] = [];
    vi.stubGlobal("matchMedia", (query: string) => {
      const q: { query: string; onChange?: () => void } = { query };
      queries.push(q);
      return {
        addEventListener: (_: string, fn: () => void) => (q.onChange = fn),
        removeEventListener: () => (q.onChange = undefined),
      };
    });
    const renders = fakePdf();
    renderPane();
    await waitFor(() => expect(scales(renders)).toEqual([1]));
    expect(queries.at(-1)?.query).toBe("(resolution: 1dppx)");
    await act(async () => new Promise((r) => setTimeout(r, 200))); // past the mount's own debounced redraw
    expect(scales(renders)).toEqual([1]);
    vi.stubGlobal("devicePixelRatio", 2);
    act(() => queries.at(-1)?.onChange?.());
    await waitFor(() => expect(scales(renders)).toEqual([1, 2]));
    expect(queries.at(-1)?.query).toBe("(resolution: 2dppx)"); // armed again at the new ratio
  });

  it("has no keyboard shortcuts: Ctrl+= and Ctrl+− stay the browser's, even with focus in the CV", async () => {
    fakePdf();
    renderPane();
    const doc = screen.getByRole("document");
    expect(doc).toHaveAttribute("tabindex", "0"); // focusable, so the keyboard can scroll it
    expect(fireEvent.keyDown(doc, { key: "=", ctrlKey: true })).toBe(true); // not prevented
    fireEvent.keyDown(doc, { key: "-", ctrlKey: true });
    expect(level()).toHaveTextContent("100%");
  });

  it("opens the next CV at the level the last one was read at", async () => {
    const renders = fakePdf();
    const first = renderPane();
    fireEvent.click(screen.getByRole("button", { name: "הגדלה" }));
    fireEvent.click(screen.getByRole("button", { name: "הגדלה" }));
    first.unmount();

    renders.length = 0;
    renderPane();
    expect(level()).toHaveTextContent("150%");
    await waitFor(() => expect(scales(renders)[0]).toBe(1.5));
  });

  it("still works, at fit, when storage throws", async () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("denied", "SecurityError");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("denied", "SecurityError");
    });
    const renders = fakePdf();
    renderPane();
    expect(level()).toHaveTextContent("100%");
    fireEvent.click(screen.getByRole("button", { name: "הגדלה" }));
    await waitFor(() => expect(scales(renders)).toContain(1.25));
  });
});

describe("CvPane: showing there is more to read", () => {
  it("shows the page at the pane's middle for a CV of more than one page, and follows the scroll", async () => {
    fakePdf({ pages: 2 });
    renderPane();
    expect(await screen.findByTestId("cv-page")).toHaveTextContent("עמוד 1 מתוך 2");
    expect(pageObserver()?.targets).toHaveLength(2);
    atMiddle(2);
    expect(screen.getByTestId("cv-page")).toHaveTextContent("עמוד 2 מתוך 2");
    atMiddle(1);
    expect(screen.getByTestId("cv-page")).toHaveTextContent("עמוד 1 מתוך 2");
  });

  it("shows no page count for a one-page CV", async () => {
    const renders = fakePdf();
    renderPane();
    await waitFor(() => expect(renders).toHaveLength(1));
    await act(async () => undefined);
    expect(screen.queryByTestId("cv-page")).toBeNull();
    expect(pageObserver()?.targets ?? []).toHaveLength(0);
  });

  it("fades the bottom edge while there is more below, and not at the end", async () => {
    const renders = fakePdf({ pages: 2 });
    renderPane();
    await waitFor(() => expect(renders).toHaveLength(1));
    const doc = screen.getByRole("document");
    const bottom = screen.getByTestId("cv-fade-bottom");
    setPane(doc, { scrollHeight: 2000, clientHeight: 600, scrollTop: 0, scrollWidth: PANE_PX, scrollLeft: 0 });
    expect(bottom).toHaveAttribute("data-visible", "true");
    expect(bottom).toHaveClass("pointer-events-none");
    setPane(doc, { scrollTop: 900 });
    expect(bottom).toHaveAttribute("data-visible", "true");
    setPane(doc, { scrollTop: 1400 });
    expect(bottom).toHaveAttribute("data-visible", "false");
    setPane(doc, { scrollTop: 1000 });
    expect(bottom).toHaveAttribute("data-visible", "true");
  });

  it("fades no side at fit width, and the sides with more beyond them when zoomed", async () => {
    const renders = fakePdf();
    renderPane();
    await waitFor(() => expect(renders).toHaveLength(1));
    const doc = screen.getByRole("document");
    setPane(doc, { scrollHeight: 800, clientHeight: 800, scrollTop: 0, scrollWidth: PANE_PX, scrollLeft: 0 });
    expect(screen.getByTestId("cv-fade-bottom")).toHaveAttribute("data-visible", "false");
    expect(screen.getByTestId("cv-fade-start")).toHaveAttribute("data-visible", "false");
    expect(screen.getByTestId("cv-fade-end")).toHaveAttribute("data-visible", "false");

    setPane(doc, { scrollWidth: PANE_PX * 2 }); // zoomed to 200%, at the start edge
    expect(screen.getByTestId("cv-fade-start")).toHaveAttribute("data-visible", "false");
    expect(screen.getByTestId("cv-fade-end")).toHaveAttribute("data-visible", "true");
    setPane(doc, { scrollLeft: PANE_PX }); // scrolled to the far side
    expect(screen.getByTestId("cv-fade-start")).toHaveAttribute("data-visible", "true");
    expect(screen.getByTestId("cv-fade-end")).toHaveAttribute("data-visible", "false");
  });
});

describe("CvPane: focus, render lifecycle and pinch", () => {
  it("keeps focus on Fit after it reaches fit, instead of dropping it to <body>", async () => {
    fakePdf();
    renderPane();
    fireEvent.click(screen.getByRole("button", { name: "הגדלה" }));
    const fit = screen.getByRole("button", { name: "התאמה לרוחב" });
    fit.focus();
    fireEvent.click(fit);
    expect(level()).toHaveTextContent("100%");
    expect(fit).toHaveAttribute("aria-disabled", "true");
    expect(fit).not.toBeDisabled();
    expect(document.activeElement).toBe(fit); // a keyboard user's next Tab goes on from here
  });

  it("marks only the buttons at their limit with data-inactive, the opt-in for the at-limit look", async () => {
    fakePdf();
    renderPane();
    const button = (name: string) => screen.getByRole("button", { name });
    expect(button("התאמה לרוחב")).toHaveAttribute("data-inactive");
    expect(button("הקטנה")).toHaveAttribute("data-inactive");
    expect(button("הגדלה")).not.toHaveAttribute("data-inactive");
    fireEvent.click(button("הגדלה"));
    expect(button("התאמה לרוחב")).not.toHaveAttribute("data-inactive");
    expect(button("הגדלה")).not.toHaveAttribute("data-inactive");
  });

  // Review of #1350: an inactive button is dimmed with opacity, a stacking context of its own, so
  // its tooltip's z-index counted only inside it and the canvas painted over the tip. The bar is
  // lifted above the sheet instead (jsdom has no painting: this pins the class; the browser check is
  // in the PR).
  it("lifts the zoom bar above the sheet, so an inactive button's tooltip is not painted under the CV", () => {
    fakePdf();
    renderPane();
    expect(screen.getByRole("toolbar")).toHaveClass("relative", "z-10");
    const zoomOut = screen.getByRole("button", { name: "הקטנה" });
    expect(zoomOut).toHaveAttribute("data-inactive");
    expect(zoomOut.querySelector("[data-tooltip]")).toHaveTextContent("הקטנה");
  });

  it("stops watching the pane's size and pixel ratio when it unmounts", async () => {
    const disconnect = vi.fn();
    const removeEventListener = vi.fn();
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        disconnect = disconnect;
      },
    );
    vi.stubGlobal("matchMedia", () => ({ addEventListener: () => undefined, removeEventListener }));
    fakePdf();
    const { unmount } = renderPane();
    expect(disconnect).not.toHaveBeenCalled();
    unmount();
    expect(disconnect).toHaveBeenCalled();
    expect(removeEventListener).toHaveBeenCalledWith("change", expect.any(Function));
  });

  it("never swaps in a stale render that finishes after a newer one, and frees its bitmap", async () => {
    const renders = fakePdf({ instant: false, cooperativeCancel: true });
    renderPane();
    await waitFor(() => expect(renders).toHaveLength(1));
    await act(async () => renders[0].finish());
    fireEvent.click(screen.getByRole("button", { name: "הגדלה" }));
    await waitFor(() => expect(scales(renders)).toEqual([1, 1.25]));
    fireEvent.click(screen.getByRole("button", { name: "הגדלה" }));
    await waitFor(() => expect(scales(renders)).toEqual([1, 1.25, 1.5]));

    await act(async () => renders[2].finish()); // the newer level first
    await waitFor(() => expect(document.querySelector("canvas")).toHaveProperty("width", 900));
    await act(async () => renders[1].finish()); // then the stale one, despite its cancel()
    expect(document.querySelectorAll("canvas")).toHaveLength(1);
    expect(document.querySelector("canvas")).toHaveProperty("width", 900);
    expect(renders[1].canvas.width).toBe(0);
  });

  it("cancels a zoom render and frees the canvases when unmounted mid-render, without reporting a failure", async () => {
    const renders = fakePdf({ instant: false });
    const onFail = vi.fn();
    const { unmount } = render(<CvPane blob={new Blob(["%PDF"])} title="cv" onFail={onFail} />);
    await waitFor(() => expect(renders).toHaveLength(1));
    await act(async () => renders[0].finish());
    fireEvent.click(screen.getByRole("button", { name: "הגדלה" }));
    await waitFor(() => expect(scales(renders)).toEqual([1, 1.25]));
    const shown = renders[0].canvas;
    expect(shown.width).toBe(600);

    unmount(); // the admin moved to the next candidate
    await act(async () => new Promise((r) => setTimeout(r, 20)));
    expect(renders[1].cancel).toHaveBeenCalled();
    expect(onFail).not.toHaveBeenCalled();
    expect(renders[1].canvas.width).toBe(0);
    expect(shown.width).toBe(0);
  });

  it("scales the drawn pages while two fingers pinch, and lands on a 5% level when they lift", async () => {
    const renders = fakePdf();
    renderPane();
    await waitFor(() => expect(renders).toHaveLength(1));
    const doc = screen.getByRole("document");
    const host = doc.firstElementChild as HTMLElement;
    const touch = (type: string, spread: number | null) => {
      const e = new Event(type, { bubbles: true, cancelable: true });
      const touches = spread === null ? [] : [{ clientX: 100, clientY: 100 }, { clientX: 100 + spread, clientY: 100 }];
      Object.defineProperty(e, "touches", { value: touches });
      act(() => {
        doc.dispatchEvent(e);
      });
      return e;
    };
    touch("touchstart", 100);
    const move = touch("touchmove", 200);
    expect(move.defaultPrevented).toBe(true); // the browser's own pinch stays out
    expect(host.style.transform).toBe("scale(2)");
    expect(level()).toHaveTextContent("100%"); // the level is set when the fingers lift
    touch("touchmove", 137);
    expect(host.style.transform).toBe("scale(1.37)");
    touch("touchend", null);
    expect(level()).toHaveTextContent("135%");
    expect(host.style.transform).toBe("");
    await waitFor(() => expect(scales(renders)).toContain(1.35));
  });
});

describe("CvPane: a zoomed CV starts where its lines begin (RTL app)", () => {
  const ENGLISH = [{ str: "Richard Williams", dir: "ltr" }, { str: "Senior Financial Advisor", dir: "ltr" }];
  const HEBREW = [{ str: "ישראל ישראלי", dir: "rtl" }, { str: "054-1234567", dir: "ltr" }, { str: "מנהל מוצר בכיר", dir: "rtl" }];

  beforeEach(() => {
    document.documentElement.dir = "rtl";
    // The sheet is as wide as the pages host's width (`zoom × 100%`) of the 600px pane.
    vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockImplementation(function (this: HTMLElement) {
      const width = parseFloat((this.firstElementChild as HTMLElement | null)?.style.width ?? "");
      return Number.isNaN(width) ? PANE_PX : Math.round((PANE_PX * width) / 100);
    });
  });
  afterEach(() => {
    document.documentElement.removeAttribute("dir");
  });

  async function openPane(text: { str: string; dir: string }[] | undefined, storedZoom?: number) {
    if (storedZoom) localStorage.setItem("rs:admin:cv-zoom", String(storedZoom));
    const renders = fakePdf({ text });
    renderPane();
    const doc = screen.getByRole("document");
    await waitFor(() => expect(doc.firstElementChild).toHaveClass("opacity-100"));
    await act(async () => new Promise((r) => setTimeout(r, 0))); // the text read settles
    return { doc, renders };
  }

  it("opens an English CV at a remembered 200% at its left edge", async () => {
    const { doc } = await openPane(ENGLISH, 2);
    expect(getComputedStyle(doc).direction).toBe("rtl");
    expect(doc.scrollLeft).toBe(-PANE_PX); // the far left of a 1200px sheet
  });

  it("opens a Hebrew CV at a remembered 200% at its right edge, as before", async () => {
    const { doc } = await openPane(HEBREW, 2);
    expect(doc.scrollLeft).toBe(0);
  });

  it("zooms an English CV in from fit at its left edge; later steps keep the pane's centre", async () => {
    const { doc } = await openPane(ENGLISH);
    expect(doc.scrollLeft).toBe(0); // fit: no sideways scroll, nothing to place
    fireEvent.click(screen.getByRole("button", { name: "הגדלה" }));
    expect(doc.scrollLeft).toBe(-150); // 750px sheet, 600px pane: the left edge, not the centre (-75)
    fireEvent.click(screen.getByRole("button", { name: "הגדלה" }));
    expect(doc.scrollLeft).toBe(-240); // (150 + 300) × 1.2 − 300: the centre point stays put
  });

  it("zooms a Hebrew or a scanned CV in from fit at its right edge", async () => {
    for (const text of [HEBREW, []]) {
      const { doc } = await openPane(text);
      fireEvent.click(screen.getByRole("button", { name: "הגדלה" }));
      expect(doc.scrollLeft).toBe(0);
      cleanup();
      localStorage.clear(); // the next one opens at fit again, not at the level just remembered
    }
  });

  it("keeps the pinch's centre when a pinch takes an English CV out of fit", async () => {
    const { doc } = await openPane(ENGLISH);
    const touch = (type: string, spread: number | null) => {
      const e = new Event(type, { bubbles: true, cancelable: true });
      const touches = spread === null ? [] : [{ clientX: 100, clientY: 100 }, { clientX: 100 + spread, clientY: 100 }];
      Object.defineProperty(e, "touches", { value: touches });
      act(() => {
        doc.dispatchEvent(e);
      });
    };
    touch("touchstart", 100);
    touch("touchmove", 200);
    touch("touchend", null);
    expect(level()).toHaveTextContent("200%");
    expect(doc.scrollLeft).toBe(-300); // the centre, where the fingers were scaling about; not the edge (-600)
  });

  describe("while the text is read (fake timers)", () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    /** A text read the test finishes by hand. */
    function heldText() {
      let finish!: (items: TextItems) => void;
      const read = new Promise<TextItems>((resolve) => (finish = resolve));
      return { read, finish };
    }
    const host = () => screen.getByRole("document").firstElementChild;
    /** Moves the fake clock, and lets React render what that changed. */
    const tick = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
    /** Lets the loading's promise chain run without moving the clock. */
    const settle = () =>
      act(async () => {
        for (let i = 0; i < 20; i++) await Promise.resolve();
      });

    it("shows a CV opened zoomed after at most 300ms, at the right edge, and does not move it when the text comes late", async () => {
      const text = heldText();
      localStorage.setItem("rs:admin:cv-zoom", "2");
      const renders = fakePdf({ text: text.read });
      renderPane();
      await settle();
      expect(renders).toHaveLength(1); // page 1 drawn, and the wait begun, at 0ms
      await tick(299);
      expect(host()).toHaveClass("opacity-0"); // still waiting for the text
      await tick(1);
      expect(host()).toHaveClass("opacity-100"); // the cap: shown without it
      const doc = screen.getByRole("document");
      expect(doc.scrollLeft).toBe(0); // the right edge, the default
      await act(async () => text.finish(ENGLISH));
      expect(doc.scrollLeft).toBe(0); // no late jump to the left edge
    });

    it("keeps a sideways scroll the reader made before the text was read", async () => {
      const text = heldText();
      localStorage.setItem("rs:admin:cv-zoom", "2");
      fakePdf({ text: text.read });
      renderPane();
      await tick(100);
      const doc = screen.getByRole("document");
      doc.scrollLeft = -200;
      fireEvent.scroll(doc);
      await act(async () => text.finish(ENGLISH));
      await tick(0);
      expect(host()).toHaveClass("opacity-100");
      expect(doc.scrollLeft).toBe(-200); // not moved to the left edge (-600)
    });

    it("does nothing more when unmounted during the wait", async () => {
      const text = heldText();
      localStorage.setItem("rs:admin:cv-zoom", "2");
      fakePdf({ text: text.read });
      const onReady = vi.fn();
      const { unmount } = render(<CvPane blob={new Blob(["%PDF"])} title="cv" onFail={() => undefined} onReady={onReady} />);
      await tick(100);
      unmount(); // the admin moved to the next candidate
      await tick(400);
      await act(async () => text.finish(ENGLISH));
      expect(onReady).not.toHaveBeenCalled();
    });

    it("keeps a superseded file's late direction from reaching the new one", async () => {
      const old = heldText();
      fakePdf({ text: old.read }); // the first file: English, read slowly
      const { rerender } = renderPane();
      await tick(100);
      fakePdf({ text: HEBREW }); // the same pane gets a new file: Hebrew
      rerender(<CvPane blob={new Blob(["%PDF-new"])} title="cv" onFail={() => undefined} />);
      await tick(100);
      await act(async () => old.finish(ENGLISH)); // the old read answers last
      fireEvent.click(screen.getByRole("button", { name: "הגדלה" }));
      expect(screen.getByRole("document").scrollLeft).toBe(0); // the Hebrew file's right edge, not -150
    });
  });
});
