import { fireEvent, render, screen } from "@testing-library/react";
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
afterEach(() => vi.clearAllMocks());

function press() {
  render(<CvButton resumePath="resumes/a.pdf" candidateName="דנה" label="פתיחת קורות החיים" />);
  fireEvent.click(screen.getByRole("button", { name: /פתיחת קורות החיים/ }));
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
});
