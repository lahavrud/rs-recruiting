import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import "@/i18n";
import { resetJobCountsCache } from "@/hooks/useJobCounts";
import AdminJobPage from "@/pages/admin/job/AdminJobPage";
import type { ApplicationWithDetails } from "@/types/candidates";
import { ApplicationStatus } from "@/types/enums";

import { resumeOf } from "../jobPageUtils";
import { replaceErrorKey } from "../useReplaceResume";

const { mockGetApplications, mockReplace, mockFetchBlob, mockToast } = vi.hoisted(() => ({
  mockGetApplications: vi.fn(),
  mockReplace: vi.fn(),
  mockFetchBlob: vi.fn(),
  mockToast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

vi.mock("@/services/adminApplications", () => ({
  getApplications: mockGetApplications,
  getApplication: vi.fn(),
  updateApplicationStatus: vi.fn(),
  replaceApplicationResume: mockReplace,
  getApplicationActivity: vi.fn().mockResolvedValue({ items: [], next_cursor: null }),
  getApplicationNotes: vi.fn().mockResolvedValue([]),
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "1", email: "admin@example.com", role: "ADMIN" } }) }));
vi.mock("@/services/adminJobs", () => ({
  getJob: vi.fn().mockResolvedValue({ id: 7, title: "מנהל מתקנים", location: "תל אביב", company_id: 1 }),
  getJobApplicationCounts: vi.fn().mockResolvedValue([]),
  deleteJob: vi.fn(),
  updateJob: vi.fn(),
}));
vi.mock("@/services/adminCandidates", () => ({ fetchResumeBlob: mockFetchBlob }));
vi.mock("@/hooks/useToast", () => ({ useToast: () => mockToast }));

const APP_ID = 1;
const SNAPSHOT = "resumes/sent-with-this-application.pdf";
const PROFILE = "resumes/profile-latest.pdf";

function app(resumePath: string | null): ApplicationWithDetails {
  return {
    id: APP_ID,
    job_id: 7,
    candidate_id: 10,
    status: ApplicationStatus.PENDING_ADMIN_REVIEW,
    created_at: "2026-12-10T08:00:00Z",
    updated_at: "2026-12-10T08:00:00Z",
    resume_path: resumePath,
    candidate: { id: 10, full_name: "דנה אחת", email: "d@example.com", phone: null, linkedin_url: null, resume_path: PROFILE },
    job: { id: 7, title: "משרה" },
  } as unknown as ApplicationWithDetails;
}

function axiosError(status: number) {
  return Object.assign(new Error("failed"), { isAxiosError: true, response: { status } });
}

function renderPage() {
  return render(
    <MemoryRouter initialEntries={[`/admin/jobs/7?candidate=${APP_ID}`]}>
      <Routes>
        <Route path="/admin/jobs/:jobId" element={<AdminJobPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

function pick(page: HTMLElement, name: string) {
  const input = page.querySelector<HTMLInputElement>('input[type="file"]');
  if (!input) throw new Error("no file input");
  const file = new File(["%PDF-1.4"], name, { type: "application/pdf" });
  fireEvent.change(input, { target: { files: [file] } });
  return file;
}

beforeEach(() => {
  vi.clearAllMocks();
  resetJobCountsCache();
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      observe() {}
      disconnect() {}
      unobserve() {}
    },
  );
  window.matchMedia = ((q: string) => ({
    matches: false,
    media: q,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  })) as unknown as typeof window.matchMedia;
  mockGetApplications.mockResolvedValue({ items: [app(SNAPSHOT)], next_cursor: null });
  mockFetchBlob.mockRejectedValue(new Error("no file in tests"));
});

describe("the CV on the job page", () => {
  it("is the one sent with this application, else the profile's", () => {
    expect(resumeOf(app(SNAPSHOT))).toBe(SNAPSHOT);
    expect(resumeOf(app(null))).toBe(PROFILE);
  });

  it("can be replaced by the admin: the new file is sent, the page takes the answer, and it says so", async () => {
    mockReplace.mockResolvedValue({ ...app("resumes/fixed.pdf"), updated_at: "2026-12-26T10:00:00Z" });
    renderPage();
    const page = await screen.findByRole("article", { name: "דנה אחת" });
    expect(within(page).getByRole("button", { name: "החלפת קורות חיים" })).toBeInTheDocument();
    const file = pick(page, "fixed.pdf");
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith(APP_ID, file));
    await waitFor(() => expect(mockToast.success).toHaveBeenCalledWith("קורות החיים הוחלפו"));
    // The sheet now reads the new file.
    fireEvent.click(within(page).getByRole("button", { name: "קריאה במסך מלא" }));
    await waitFor(() => expect(mockFetchBlob).toHaveBeenCalledWith("fixed.pdf"));
    expect(mockFetchBlob).not.toHaveBeenCalledWith("profile-latest.pdf");
  });

  it("says in Hebrew why a file was refused, with no toast", async () => {
    mockReplace.mockRejectedValue(axiosError(422));
    renderPage();
    const page = await screen.findByRole("article", { name: "דנה אחת" });
    pick(page, "cv.pdf");
    expect(await within(page).findByRole("alert")).toHaveTextContent("אפשר להעלות רק קובץ PDF או Word");
    expect(mockToast.success).not.toHaveBeenCalled();
  });

  it("maps every refusal to its own message key", () => {
    expect(replaceErrorKey(axiosError(413))).toBe("tooLarge"); // eslint-disable-line no-magic-numbers -- the status under test
    expect(replaceErrorKey(axiosError(422))).toBe("type");
    expect(replaceErrorKey(axiosError(400))).toBe("unreadable");
    expect(replaceErrorKey(axiosError(409))).toBe("notAllowed");
    expect(replaceErrorKey(axiosError(404))).toBe("notFound");
    expect(replaceErrorKey(new Error("offline"))).toBe("generic");
  });
});
