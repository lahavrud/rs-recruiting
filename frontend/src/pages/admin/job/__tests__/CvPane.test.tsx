import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import "@/i18n";
import CvPane from "../components/CvPane";

const { mockGetDocument } = vi.hoisted(() => ({ mockGetDocument: vi.fn() }));
vi.mock("../pdfjsLoader", () => ({ getDocument: mockGetDocument }));

/** The pane is 600px wide and the page 600pt wide, so "fit" is scale 1 (jsdom's devicePixelRatio is 1). */
const PANE_PX = 600;

interface Render {
  scale: number;
  cancel: ReturnType<typeof vi.fn>;
  finish: () => void;
}

/** A one-page PDF whose renders the test finishes by hand (or at once, with `instant`). */
function fakePdf({ instant = true } = {}) {
  const renders: Render[] = [];
  const page = {
    getViewport: ({ scale }: { scale: number }) => ({ width: 600 * scale, height: 800 * scale }),
    render: ({ viewport }: { viewport: { width: number } }) => {
      let finish!: () => void;
      let fail!: (e: Error) => void;
      const promise = new Promise<void>((resolve, reject) => {
        finish = resolve;
        fail = reject;
      });
      const cancel = vi.fn(() => fail(new Error("RenderingCancelledException")));
      renders.push({ scale: viewport.width / 600, cancel, finish });
      if (instant) finish();
      return { promise, cancel };
    },
  };
  mockGetDocument.mockReturnValue({ promise: Promise.resolve({ numPages: 1, getPage: () => Promise.resolve(page) }), destroy: vi.fn() });
  return renders;
}

const scales = (renders: Render[]) => renders.map((r) => r.scale);
const level = () => screen.getByRole("status");

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal("IntersectionObserver", class { observe() {} disconnect() {} unobserve() {} });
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
    expect(screen.getByRole("button", { name: "התאמה לרוחב" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "הקטנה" })).toBeDisabled();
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
    expect(zoomIn).toBeDisabled();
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

  it("zooms on Ctrl+= and Ctrl+− while the CV has focus", async () => {
    fakePdf();
    renderPane();
    const doc = screen.getByRole("document");
    expect(doc).toHaveAttribute("tabindex", "0");
    expect(fireEvent.keyDown(doc, { key: "=", ctrlKey: true })).toBe(false);
    expect(level()).toHaveTextContent("125%");
    fireEvent.keyDown(doc, { key: "-", ctrlKey: true });
    expect(level()).toHaveTextContent("100%");
    fireEvent.keyDown(doc, { key: "=" }); // no Ctrl: nothing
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
