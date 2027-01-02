import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import "@/i18n";
import CvPane from "../components/CvPane";

// CvPane as the phone reader uses it (`pageNav`, `maxPixels`), and the sheet's memory: pages far from
// view give their canvas back. The desk's zoom and scroll are in CvPane.test.tsx.

const { mockGetDocument } = vi.hoisted(() => ({ mockGetDocument: vi.fn() }));
vi.mock("../pdfjsLoader", () => ({ getDocument: mockGetDocument }));

/** The pane is 600px wide and the page 600pt wide, so "fit" is scale 1 (jsdom's devicePixelRatio is 1). */
const PANE_PX = 600;

interface Render {
  scale: number;
  canvas: HTMLCanvasElement;
}

/** A PDF whose pages render at once; each render is recorded. */
function fakePdf({ pages = 1 }: { pages?: number } = {}) {
  const renders: Render[] = [];
  const page = {
    getViewport: ({ scale }: { scale: number }) => ({ width: 600 * scale, height: 800 * scale }),
    render: ({ canvas, viewport }: { canvas: HTMLCanvasElement; viewport: { width: number } }) => {
      renders.push({ scale: viewport.width / 600, canvas });
      return { promise: Promise.resolve(), cancel: vi.fn() };
    },
  };
  mockGetDocument.mockReturnValue({ promise: Promise.resolve({ numPages: pages, getPage: () => Promise.resolve(page) }), destroy: vi.fn() });
  return renders;
}

const scales = (renders: Render[]) => renders.map((r) => r.scale);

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

describe("CvPane in the phone reader: pages and memory", () => {
  const drawObserver = () => observers.find((o) => o.margin === "600px 0px")!;
  const keepObserver = () => observers.find((o) => o.margin === "2400px 0px")!;
  /** Tells an observer which pages (1-based) are inside its margin now. */
  function report(o: (typeof observers)[number], inside: number[]) {
    const entries = o.targets.map((target, i) => ({ target, isIntersecting: inside.includes(i + 1) }) as IntersectionObserverEntry);
    act(() => o.callback(entries, {} as IntersectionObserver));
  }

  it("steps a page at a time with the bar's buttons, never past the first or the last", async () => {
    fakePdf({ pages: 3 });
    render(<CvPane blob={new Blob(["%PDF"])} title="cv" onFail={() => undefined} pageNav />);
    expect(await screen.findByTestId("cv-page")).toHaveTextContent("1 / 3");
    expect(screen.getByTestId("cv-page")).toHaveTextContent("עמוד 1 מתוך 3");
    const prev = screen.getByRole("button", { name: "העמוד הקודם" });
    const next = screen.getByRole("button", { name: "העמוד הבא" });
    expect(prev).toHaveAttribute("aria-disabled", "true");

    const doc = screen.getByRole("document");
    const pages = Array.from(doc.firstElementChild!.children) as HTMLElement[];
    // jsdom has no layout: each page is 800px tall, and the pane's top is at 0.
    pages.forEach((el, i) => vi.spyOn(el, "getBoundingClientRect").mockImplementation(() => ({ top: i * 800 - doc.scrollTop }) as DOMRect));
    fireEvent.click(next);
    expect(doc.scrollTop).toBe(800);
    expect(screen.getByTestId("cv-page")).toHaveTextContent("2 / 3");
    fireEvent.click(next);
    expect(doc.scrollTop).toBe(1600);
    expect(next).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(next); // inactive at the last page: nothing moves
    expect(doc.scrollTop).toBe(1600);
    expect(screen.getByTestId("cv-page")).toHaveTextContent("3 / 3");
  });

  it("has no page buttons on the desk, where the page is only shown", async () => {
    fakePdf({ pages: 3 });
    renderPane();
    expect(await screen.findByTestId("cv-page")).toHaveTextContent("עמוד 1 מתוך 3");
    expect(screen.queryByRole("button", { name: "העמוד הבא" })).toBeNull();
  });

  it("frees a page's canvas once it scrolls far away, and draws it again as it comes near", async () => {
    const renders = fakePdf({ pages: 3 });
    renderPane();
    await waitFor(() => expect(renders).toHaveLength(1)); // page 1 only, until the others near the pane
    report(drawObserver(), [1, 2]);
    await waitFor(() => expect(renders).toHaveLength(2));
    const page2 = () => screen.getByRole("document").firstElementChild!.children[1].querySelector("canvas")!;
    await waitFor(() => expect(page2().width).toBe(600));

    report(drawObserver(), [3]);
    report(keepObserver(), [3]); // pages 1 and 2 are now far above
    expect(page2().width).toBe(0);
    expect(renders[0].canvas.width).toBe(0);

    report(drawObserver(), [2, 3]);
    await waitFor(() => expect(page2().width).toBe(600));
  });

  it("keeps a page's canvas inside the pixel budget it is given (a phone's)", async () => {
    const renders = fakePdf();
    // a 600×800 page at fit is 480,000 px; a 120,000 px budget draws it at half scale
    render(<CvPane blob={new Blob(["%PDF"])} title="cv" onFail={() => undefined} maxPixels={120_000} />);
    await waitFor(() => expect(scales(renders)).toEqual([0.5]));
  });
});

describe("CvPane in the phone reader: zoom is not remembered", () => {
  it("opens at fit width even after the desk stored a level, and stores nothing", async () => {
    localStorage.setItem("rs:admin:cv-zoom", "2");
    const renders = fakePdf();
    render(<CvPane blob={new Blob(["%PDF"])} title="cv" onFail={() => undefined} pageNav />);
    await waitFor(() => expect(scales(renders)).toEqual([1]));
    fireEvent.click(screen.getByRole("button", { name: "הגדלה" }));
    await waitFor(() => expect(scales(renders)).toEqual([1, 1.25]));
    expect(localStorage.getItem("rs:admin:cv-zoom")).toBe("2");
  });
});
