import { act, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import "@/i18n";
import ResumePaper from "../components/ResumePaper";

const { mockLoadResume, mockGetDocument } = vi.hoisted(() => ({ mockLoadResume: vi.fn(), mockGetDocument: vi.fn() }));
vi.mock("../resumeCache", () => ({ loadResume: mockLoadResume }));
vi.mock("../pdfjsLoader", () => ({ getDocument: mockGetDocument }));

function fakeDoc(render: () => Promise<void>) {
  const page = {
    getViewport: () => ({ width: 600, height: 800 }),
    render: () => ({ promise: render() }),
  };
  return { promise: Promise.resolve({ numPages: 2, getPage: () => Promise.resolve(page) }), destroy: vi.fn() };
}

/** The element that fades in: the pages' host, inside the sheet's scroller. */
const pagesHost = () => document.querySelector("[role=document] > div") as HTMLElement;

beforeEach(() => {
  vi.stubGlobal("IntersectionObserver", class { observe() {} disconnect() {} unobserve() {} });
  vi.stubGlobal("fetch", vi.fn());
  mockLoadResume.mockResolvedValue({ kind: "pdf", url: "blob:cv", blob: new Blob(["%PDF"]) });
});
afterEach(() => vi.unstubAllGlobals());

describe("ResumePaper paper theme", () => {
  it.each([
    ["no CV", null, true],
    ["the phone panel", "resumes/a.pdf", false],
    ["the inline sheet", "resumes/a.pdf", true],
  ] as const)("%s sits in a nested paper scope, so it paints with the semantic tokens", (_name, path, isWide) => {
    mockGetDocument.mockReturnValue(fakeDoc(() => Promise.resolve()));
    const { container } = render(<ResumePaper resumePath={path} name="דנה" isWide={isWide} />);
    const sheet = container.querySelector("[data-theme=paper]");
    expect(sheet).not.toBeNull();
    expect(sheet).toHaveClass("bg-surface", "text-fg");
  });
});

describe("ResumePaper (wide)", () => {
  it("shows the paper, with nothing drawn, until page 1 has rendered, then fades the pages in", async () => {
    let finish!: () => void;
    mockGetDocument.mockReturnValue(fakeDoc(() => new Promise<void>((r) => (finish = r))));
    render(<ResumePaper resumePath="resumes/a.pdf" name="דנה" isWide />);
    await waitFor(() => expect(document.querySelectorAll("canvas").length).toBe(2));
    expect(pagesHost()).toHaveClass("opacity-0");
    expect(document.querySelector("iframe")).toBeNull();
    await act(async () => finish());
    await waitFor(() => expect(pagesHost()).toHaveClass("opacity-100"));
  });

  it("reads the bytes from the cached object URL, with no second download", async () => {
    mockGetDocument.mockReturnValue(fakeDoc(() => Promise.resolve()));
    render(<ResumePaper resumePath="resumes/a.pdf" name="דנה" isWide />);
    await waitFor(() => expect(pagesHost()).toHaveClass("opacity-100"));
    expect(mockLoadResume).toHaveBeenCalledTimes(1);
    // the object URL is never fetched (the production CSP blocks blob: in connect-src)
    expect(fetch).not.toHaveBeenCalled();
  });

  it("falls back to the browser's viewer in an iframe when pdf.js fails", async () => {
    mockGetDocument.mockReturnValue({
      get promise() {
        return Promise.reject(new Error("bad pdf"));
      },
      destroy: vi.fn(),
    });
    render(<ResumePaper resumePath="resumes/a.pdf" name="דנה" isWide />);
    expect(await screen.findByTitle(/דנה/)).toBeInstanceOf(HTMLIFrameElement);
    expect(document.querySelector("canvas")).toBeNull();
  });

  it("offers only the full-screen reader for a file that is not a PDF (pdf.js is never started)", async () => {
    mockLoadResume.mockResolvedValue({ kind: "other" });
    render(<ResumePaper resumePath="resumes/a.docx" name="דנה" isWide />);
    expect(await screen.findByRole("button", { name: "קריאה במסך מלא" })).toBeInTheDocument();
    expect(mockGetDocument).not.toHaveBeenCalled();
  });

  it("shows a quiet cue on the paper when no ink has arrived after 400ms, and fades it as the page draws", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let finish!: () => void;
    mockGetDocument.mockReturnValue(fakeDoc(() => new Promise<void>((r) => (finish = r))));
    render(<ResumePaper resumePath="resumes/a.pdf" name="דנה" isWide />);
    expect(screen.getByTestId("cv-cue")).toHaveAttribute("data-visible", "false");
    await act(async () => vi.advanceTimersByTime(300));
    expect(screen.getByTestId("cv-cue")).toHaveAttribute("data-visible", "false");
    await act(async () => vi.advanceTimersByTime(200));
    expect(screen.getByTestId("cv-cue")).toHaveAttribute("data-visible", "true");
    await act(async () => finish());
    await waitFor(() => expect(screen.getByTestId("cv-cue")).toHaveAttribute("data-visible", "false"));
    vi.useRealTimers();
  });

  it("never shows the cue when the ink arrives before 400ms", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    mockGetDocument.mockReturnValue(fakeDoc(() => Promise.resolve()));
    render(<ResumePaper resumePath="resumes/a.pdf" name="דנה" isWide />);
    await waitFor(() => expect(pagesHost()).toHaveClass("opacity-100"));
    await act(async () => vi.advanceTimersByTime(600));
    expect(screen.getByTestId("cv-cue")).toHaveAttribute("data-visible", "false");
    vi.useRealTimers();
  });
});
