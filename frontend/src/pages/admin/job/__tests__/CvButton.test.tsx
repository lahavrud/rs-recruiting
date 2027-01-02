import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import "@/i18n";
import CvButton from "../components/CvButton";

const { wide, mockLoadResume, mockFetchBlob } = vi.hoisted(() => ({
  wide: { value: true },
  mockLoadResume: vi.fn(),
  mockFetchBlob: vi.fn(),
}));
vi.mock("@/hooks/useIsWide", () => ({ useIsWide: () => wide.value }));
vi.mock("@/utils/resume", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/utils/resume")>()),
  isIOS: () => false,
}));
vi.mock("../resumeCache", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../resumeCache")>()),
  loadResume: mockLoadResume,
}));
vi.mock("@/services/adminCandidates", () => ({ fetchResumeBlob: mockFetchBlob }));
vi.mock("../pdfjsLoader", () => ({ getDocument: vi.fn() }));

beforeEach(() => {
  mockLoadResume.mockReturnValue(new Promise(() => undefined));
  mockFetchBlob.mockReturnValue(new Promise(() => undefined));
});
afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

// A new element each time: a rerender with the same element would be skipped, and the width never read.
const button = () => <CvButton resumePath="resumes/a.pdf" candidateName="דנה" label="פתיחת קורות החיים" />;
function press() {
  const view = render(button());
  fireEvent.click(screen.getByRole("button", { name: /פתיחת קורות החיים/ }));
  return view;
}

describe("CvButton (the person page's CV)", () => {
  it("opens the phone reader on a phone", () => {
    wide.value = false;
    press();
    expect(screen.getByRole("dialog", { name: "קורות החיים של דנה" })).toBeInTheDocument();
    expect(mockLoadResume).toHaveBeenCalledWith("resumes/a.pdf");
    expect(mockFetchBlob).not.toHaveBeenCalled();
  });

  it("keeps the browser's own viewer on a wide screen", () => {
    wide.value = true;
    press();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByText("קובץ קורות חיים")).toBeInTheDocument();
    expect(mockFetchBlob).toHaveBeenCalledWith("a.pdf");
  });

  it("keeps the phone reader open when the phone turns sideways past the breakpoint", () => {
    wide.value = false;
    const { rerender } = press();
    const dialog = screen.getByRole("dialog", { name: "קורות החיים של דנה" });
    wide.value = true; // 412x915 → 915x412
    act(() => rerender(button()));
    expect(screen.getByRole("dialog", { name: "קורות החיים של דנה" })).toBe(dialog);
    expect(screen.queryByText("קובץ קורות חיים")).toBeNull(); // not swapped for the ResumeViewer
    expect(mockFetchBlob).not.toHaveBeenCalled();
  });

  it("opens the phone reader on a wide touch screen (pointer: coarse), such as an Android tablet", () => {
    wide.value = true;
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("pointer: coarse"), addEventListener() {}, removeEventListener() {} }));
    press();
    expect(screen.getByRole("dialog", { name: "קורות החיים של דנה" })).toBeInTheDocument();
    expect(mockFetchBlob).not.toHaveBeenCalled();
  });

  it("chooses again at the next open, once the reader is closed", () => {
    wide.value = false;
    const { rerender } = press();
    fireEvent.click(screen.getByRole("button", { name: "סגירה" }));
    wide.value = true;
    act(() => rerender(button()));
    fireEvent.click(screen.getByRole("button", { name: /פתיחת קורות החיים/ }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByText("קובץ קורות חיים")).toBeInTheDocument();
  });
});
