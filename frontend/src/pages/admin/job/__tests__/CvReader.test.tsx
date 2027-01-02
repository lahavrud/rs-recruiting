import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import "@/i18n";
import CvReader from "../components/CvReader";

const { mockLoadResume, mockGetDocument, mockDownload, ios } = vi.hoisted(() => ({
  mockLoadResume: vi.fn(),
  mockGetDocument: vi.fn(),
  mockDownload: vi.fn(() => Promise.resolve(true)),
  ios: { value: false },
}));
vi.mock("../resumeCache", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../resumeCache")>()),
  loadResume: mockLoadResume,
}));
vi.mock("../pdfjsLoader", () => ({ getDocument: mockGetDocument }));
vi.mock("@/utils/resume", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/utils/resume")>()),
  downloadOrShareBlob: mockDownload,
  isIOS: () => ios.value,
}));

function fakeDoc(pages = 2) {
  const page = {
    getViewport: ({ scale }: { scale: number }) => ({ width: 600 * scale, height: 800 * scale }),
    render: () => ({ promise: Promise.resolve(), cancel: () => undefined }),
  };
  return { promise: Promise.resolve({ numPages: pages, getPage: () => Promise.resolve(page) }), destroy: vi.fn() };
}
const notFound = () => Object.assign(new Error("HTTP 404"), { isAxiosError: true, response: { status: 404 } });
const PDF = new Blob(["%PDF"], { type: "application/pdf" });
const DOCX = new Blob(["PK"], { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });

function open(path = "resumes/a.pdf", props: Partial<Parameters<typeof CvReader>[0]> = {}) {
  const onClose = vi.fn();
  render(
    <>
      <button type="button">מאחור</button>
      <CvReader resumePath={path} name="דנה לוי" onClose={onClose} {...props} />
    </>,
  );
  return { onClose };
}

beforeEach(() => {
  ios.value = false;
  vi.stubGlobal("IntersectionObserver", class { observe() {} disconnect() {} unobserve() {} });
  mockGetDocument.mockReturnValue(fakeDoc());
  mockLoadResume.mockResolvedValue({ kind: "pdf", url: "blob:cv", blob: PDF });
  mockDownload.mockClear();
});
afterEach(() => vi.unstubAllGlobals());

describe("CvReader", () => {
  it("draws a PDF with the desk's renderer, full screen, with page buttons and the zoom bar", async () => {
    open();
    const dialog = screen.getByRole("dialog", { name: "קורות החיים של דנה לוי" });
    await waitFor(() => expect(dialog.querySelectorAll("canvas")).toHaveLength(2));
    expect(screen.getByRole("toolbar", { name: "גודל התצוגה" })).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "העמוד הבא" })).toBeInTheDocument();
    expect(dialog.querySelector("iframe")).toBeNull();
    // the sheet paints with the paper theme, the bar with the admin's
    expect(dialog.querySelector("[data-theme=paper]")).not.toBeNull();
    expect(screen.getByText(/PDF/)).toBeInTheDocument();
  });

  it("is modal: focus starts on the reader (named for the candidate), the page behind is inert, Escape closes", async () => {
    const { onClose } = open();
    await waitFor(() => expect(screen.getByRole("dialog", { name: "קורות החיים של דנה לוי" })).toHaveFocus());
    expect(screen.getByText("מאחור").closest("[inert]")).not.toBeNull();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("downloads the file from the bar, named for the candidate, and opens the original in a new tab", async () => {
    open();
    fireEvent.click(await screen.findByRole("button", { name: "הורדה" }));
    expect(mockDownload).toHaveBeenCalledWith(PDF, "דנה-לוי-resume.pdf");
    const original = screen.getByRole("link", { name: "פתיחת הקובץ המקורי" });
    expect(original).toHaveAttribute("href", "blob:cv");
    expect(original).toHaveAttribute("target", "_blank");
  });

  it("offers no new-tab original on iOS, whose download is the share sheet (it previews the file too)", async () => {
    ios.value = true;
    open();
    expect(await screen.findByRole("button", { name: "הורדה" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "פתיחת הקובץ המקורי" })).toBeNull();
  });

  it("says a DOCX has no preview and offers the download, as the desk does; pdf.js never starts", async () => {
    mockLoadResume.mockResolvedValue({ kind: "other", blob: DOCX });
    open("resumes/a.docx");
    expect(await screen.findByText("אין תצוגה מקדימה לקובץ זה")).toBeInTheDocument();
    // one download: the notice's own (the bar has none while nothing is drawn)
    fireEvent.click(screen.getByRole("button", { name: "הורדה" }));
    expect(mockDownload).toHaveBeenCalledWith(DOCX, "דנה-לוי-resume.docx");
    expect(mockGetDocument).not.toHaveBeenCalled();
    expect(screen.getByText(/Word/)).toBeInTheDocument();
  });

  it("falls back to the download when pdf.js cannot open the file", async () => {
    mockGetDocument.mockReturnValue({
      get promise() {
        return Promise.reject(new Error("bad pdf"));
      },
      destroy: vi.fn(),
    });
    open();
    expect(await screen.findByText("אי אפשר להציג את הקובץ כאן")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "הורדה" })).toBeInTheDocument();
    expect(document.querySelector("canvas")).toBeNull();
  });

  it("says when the file is gone, and tells the opener", async () => {
    mockLoadResume.mockRejectedValue(notFound());
    const onNotFound = vi.fn();
    open("resumes/gone.pdf", { onNotFound });
    expect(await screen.findByText("קובץ קורות החיים אינו זמין")).toBeInTheDocument();
    expect(onNotFound).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: "הורדה" })).toBeNull();
  });

  it("offers a retry for a fetch that failed for another reason", async () => {
    mockLoadResume.mockRejectedValueOnce(Object.assign(new Error("HTTP 500"), { isAxiosError: true, response: { status: 500 } }));
    open();
    fireEvent.click(await screen.findByRole("button", { name: "ניסיון נוסף" }));
    await waitFor(() => expect(document.querySelectorAll("canvas")).toHaveLength(2));
    expect(mockLoadResume).toHaveBeenCalledTimes(2);
  });

  it("keeps the page behind from scrolling while open, and gives it back on close", () => {
    document.body.style.overflow = "";
    const onClose = vi.fn();
    const { unmount } = render(<CvReader resumePath="resumes/a.pdf" name="דנה" onClose={onClose} />);
    expect(document.body.style.overflow).toBe("hidden");
    unmount();
    expect(document.body.style.overflow).toBe("");
  });
});
