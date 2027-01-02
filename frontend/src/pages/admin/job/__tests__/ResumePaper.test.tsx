import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import "@/i18n";
import ResumePaper from "../components/ResumePaper";

const { mockLoadResume, mockGetDocument, mockFetchBlob, mockDownload } = vi.hoisted(() => ({
  mockLoadResume: vi.fn(),
  mockGetDocument: vi.fn(),
  mockFetchBlob: vi.fn(),
  mockDownload: vi.fn(() => Promise.resolve(true)),
}));
vi.mock("@/utils/resume", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/utils/resume")>()),
  downloadOrShareBlob: mockDownload,
}));
vi.mock("../resumeCache", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../resumeCache")>()),
  loadResume: mockLoadResume,
}));
vi.mock("@/services/adminCandidates", () => ({ fetchResumeBlob: mockFetchBlob }));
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
afterEach(() => {
  vi.unstubAllGlobals();
  mockDownload.mockClear();
});

/** A touch-first screen (`pointer: coarse`), as an Android tablet or a phone turned sideways. */
function touchScreen() {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("pointer: coarse"), addEventListener() {}, removeEventListener() {} }));
}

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

  it("offers the download for a DOCX, which is never drawn (pdf.js is never started)", async () => {
    const docx = new Blob(["PK"], { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
    mockLoadResume.mockResolvedValue({ kind: "other", blob: docx });
    render(<ResumePaper resumePath="resumes/a.docx" name="דנה" isWide />);
    fireEvent.click(await screen.findByRole("button", { name: "הורדה" }));
    await waitFor(() => expect(mockDownload).toHaveBeenCalledWith(docx, "דנה-resume.docx"));
    expect(screen.queryByRole("button", { name: "קריאה במסך מלא" })).toBeNull();
    expect(mockGetDocument).not.toHaveBeenCalled();
  });

  it("opens the phone reader, not the browser's viewer, on a wide touch screen (an Android tablet)", async () => {
    touchScreen();
    mockGetDocument.mockReturnValue(fakeDoc(() => Promise.resolve()));
    render(<ResumePaper resumePath="resumes/a.pdf" name="דנה" isWide />);
    await waitFor(() => expect(pagesHost()).toHaveClass("opacity-100"));
    fireEvent.click(screen.getAllByRole("button", { name: "פתיחה במסך מלא" })[0]);
    expect(screen.getByRole("dialog", { name: "קורות החיים של דנה" })).toBeInTheDocument();
    expect(screen.queryByText("קובץ קורות חיים")).toBeNull(); // the ResumeViewer's header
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

describe("ResumePaper missing file", () => {
  const MISSING = "הקובץ אינו זמין. אפשר להעלות קובץ חדש.";
  const notFound = () => Object.assign(new Error("HTTP 404"), { isAxiosError: true, response: { status: 404 } });

  it("says on the sheet that the file is gone, with nothing to open (wide)", async () => {
    mockLoadResume.mockRejectedValue(notFound());
    render(<ResumePaper resumePath="resumes/gone.pdf" name="דנה" isWide />);
    expect(await screen.findByText(MISSING)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "קריאה במסך מלא" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "פתיחה במסך מלא" })).not.toBeInTheDocument();
  });

  it("keeps the reader for a fetch that failed for another reason (wide)", async () => {
    mockLoadResume.mockRejectedValue(Object.assign(new Error("HTTP 500"), { isAxiosError: true, response: { status: 500 } }));
    render(<ResumePaper resumePath="resumes/a.pdf" name="דנה" isWide />);
    expect(await screen.findByRole("button", { name: "קריאה במסך מלא" })).toBeInTheDocument();
    expect(screen.queryByText(MISSING)).not.toBeInTheDocument();
  });

  it("on a phone, learns it from the reader and says it on the sheet once the reader closes", async () => {
    mockLoadResume.mockRejectedValue(notFound());
    render(<ResumePaper resumePath="resumes/gone.pdf" name="דנה" isWide={false} />);
    fireEvent.click(screen.getByRole("button", { name: "קריאה במסך מלא" }));
    expect(await screen.findByText(MISSING)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /סגירה/ }));
    expect(screen.getByText(MISSING)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "קריאה במסך מלא" })).not.toBeInTheDocument();
  });

  it("forgets the missing state when the application gets a new file (phone)", async () => {
    mockLoadResume.mockRejectedValue(notFound());
    const { rerender } = render(<ResumePaper resumePath="resumes/gone.pdf" name="דנה" isWide={false} />);
    fireEvent.click(screen.getByRole("button", { name: "קריאה במסך מלא" }));
    expect(await screen.findByText(MISSING)).toBeInTheDocument();
    rerender(<ResumePaper resumePath="resumes/new.pdf" name="דנה" isWide={false} />);
    expect(screen.queryByText(MISSING)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "קריאה במסך מלא" })).toBeInTheDocument();
  });
});

describe("ResumePaper (phone)", () => {
  it("says what the file is and downloads nothing until the reader opens", async () => {
    mockGetDocument.mockReturnValue(fakeDoc(() => Promise.resolve()));
    render(<ResumePaper resumePath="resumes/a.pdf" name="דנה" isWide={false} />);
    expect(screen.getByText("קורות חיים")).toBeInTheDocument();
    expect(screen.getByText(/PDF/)).toBeInTheDocument();
    expect(mockLoadResume).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "קריאה במסך מלא" }));
    const reader = await screen.findByRole("dialog", { name: "קורות החיים של דנה" });
    expect(mockLoadResume).toHaveBeenCalledWith("resumes/a.pdf");
    // the desk's renderer, full screen: pdf.js pages, never the browser's viewer in an iframe
    await waitFor(() => expect(reader.querySelectorAll("canvas").length).toBe(2));
    expect(reader.querySelector("iframe")).toBeNull();
  });

  it("says up front that a DOCX cannot be shown here, and its action is the download itself", async () => {
    const docx = new Blob(["PK"], { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
    mockLoadResume.mockResolvedValue({ kind: "other", blob: docx });
    render(<ResumePaper resumePath="resumes/a.docx" name="דנה" isWide={false} />);
    expect(screen.getByText("אי אפשר להציג את הקובץ כאן")).toBeInTheDocument();
    expect(screen.getByText(/Word/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "קריאה במסך מלא" })).toBeNull();
    expect(mockLoadResume).not.toHaveBeenCalled(); // nothing downloads until asked
    fireEvent.click(screen.getByRole("button", { name: "הורדה" }));
    await waitFor(() => expect(mockDownload).toHaveBeenCalledWith(docx, "דנה-resume.docx"));
    expect(screen.queryByRole("dialog")).toBeNull(); // no second "no preview" screen
  });

  it("says so on the sheet when the DOCX download fails, and that the file is gone on a 404", async () => {
    mockLoadResume.mockRejectedValueOnce(Object.assign(new Error("HTTP 500"), { isAxiosError: true, response: { status: 500 } }));
    render(<ResumePaper resumePath="resumes/a.docx" name="דנה" isWide={false} />);
    fireEvent.click(screen.getByRole("button", { name: "הורדה" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("לא הצלחנו לטעון את קורות החיים.");
    mockLoadResume.mockRejectedValueOnce(Object.assign(new Error("HTTP 404"), { isAxiosError: true, response: { status: 404 } }));
    fireEvent.click(screen.getByRole("button", { name: "הורדה" }));
    expect(await screen.findByText("הקובץ אינו זמין. אפשר להעלות קובץ חדש.")).toBeInTheDocument();
    expect(mockDownload).not.toHaveBeenCalled();
  });

  it("keeps the open reader when the phone turns sideways and the sheet switches to the wide layout", async () => {
    touchScreen();
    mockGetDocument.mockReturnValue(fakeDoc(() => Promise.resolve()));
    const { rerender } = render(<ResumePaper resumePath="resumes/a.pdf" name="דנה" isWide={false} />);
    fireEvent.click(screen.getByRole("button", { name: "קריאה במסך מלא" }));
    const dialog = screen.getByRole("dialog", { name: "קורות החיים של דנה" });
    rerender(<ResumePaper resumePath="resumes/a.pdf" name="דנה" isWide />); // 412x915 → 915x412
    expect(screen.getByRole("dialog", { name: "קורות החיים של דנה" })).toBe(dialog);
    expect(document.querySelector("iframe")).toBeNull();
    // Closed there, focus goes to the wide sheet's open button (its opener is gone), not <body>.
    fireEvent.click(screen.getByRole("button", { name: "סגירה" }));
    await waitFor(() => expect(document.activeElement).toHaveAccessibleName("פתיחה במסך מלא"));
  });

  it("keeps the reader it opened (the phone reader) even on a desktop that turns wide while open", () => {
    const { rerender } = render(<ResumePaper resumePath="resumes/a.pdf" name="דנה" isWide={false} />);
    fireEvent.click(screen.getByRole("button", { name: "קריאה במסך מלא" }));
    rerender(<ResumePaper resumePath="resumes/a.pdf" name="דנה" isWide />);
    expect(screen.getByRole("dialog", { name: "קורות החיים של דנה" })).toBeInTheDocument();
    expect(screen.queryByText("קובץ קורות חיים")).toBeNull();
  });

  it("closes the reader and gives focus back to the button that opened it", async () => {
    mockGetDocument.mockReturnValue(fakeDoc(() => Promise.resolve()));
    render(<ResumePaper resumePath="resumes/a.pdf" name="דנה" isWide={false} />);
    const open = screen.getByRole("button", { name: "קריאה במסך מלא" });
    open.focus();
    fireEvent.click(open);
    await waitFor(() => expect(screen.getByRole("dialog")).toHaveFocus());
    fireEvent.click(screen.getByRole("button", { name: "סגירה" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(open).toHaveFocus();
  });
});
