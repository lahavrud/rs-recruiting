import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import "@/i18n";
import { resetJobCountsCache } from "@/hooks/useJobCounts";
import AdminJobPage from "@/pages/admin/job/AdminJobPage";

const { mockGetJob, mockCounts, mockApprove, mockReject } = vi.hoisted(() => ({
  mockGetJob: vi.fn(),
  mockCounts: vi.fn(),
  mockApprove: vi.fn(),
  mockReject: vi.fn(),
}));

vi.mock("@/services/adminApplications", () => ({
  getApplications: vi.fn().mockResolvedValue({ items: [], next_cursor: null }),
  getApplication: vi.fn(),
  updateApplicationStatus: vi.fn(),
  getApplicationActivity: vi.fn().mockResolvedValue({ items: [], next_cursor: null }),
}));
vi.mock("@/services/adminJobs", () => ({
  getJob: mockGetJob,
  getJobApplicationCounts: mockCounts,
  approveJob: mockApprove,
  rejectJob: mockReject,
  deleteJob: vi.fn(),
  updateJob: vi.fn(),
}));
vi.mock("@/hooks/useToast", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }) }));

const PENDING = { id: 9, title: "רכזת גיוס", location: "חיפה", company_id: 1, status: "PENDING_APPROVAL" };
const HOLD_WAIT = { timeout: 3000 };

function axiosError(status: number) {
  return Object.assign(new Error("failed"), { isAxiosError: true, response: { status } });
}

function renderPage() {
  return render(
    <MemoryRouter initialEntries={["/admin/jobs/9"]}>
      <Routes>
        <Route path="/admin/jobs/:jobId" element={<AdminJobPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

/** A real press: the pointer goes down first, so the button's arming delay does not apply. */
function press(el: HTMLElement) {
  fireEvent.pointerDown(el);
  fireEvent.click(el);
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
    matches: true,
    media: q,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  })) as unknown as typeof window.matchMedia;
  mockGetJob.mockResolvedValue(PENDING);
  mockCounts.mockResolvedValue([
    { job_id: 9, title: "רכזת גיוס", company_name: "חברה א", job_status: "PENDING_APPROVAL", counts: {}, new_candidates: [] },
  ]);
});

describe("PendingApproval on the job page", () => {
  it("shows no bar for a published job", async () => {
    mockGetJob.mockResolvedValue({ ...PENDING, status: "PUBLISHED" });
    renderPage();
    await screen.findByText("רכזת גיוס", { selector: "span" });
    expect(screen.queryByRole("region", { name: "המשרה ממתינה לאישור" })).not.toBeInTheDocument();
  });

  it("approves: confirms on the button, then the bar leaves", async () => {
    mockApprove.mockResolvedValue({ ...PENDING, status: "PUBLISHED" });
    renderPage();
    const bar = await screen.findByRole("region", { name: "המשרה ממתינה לאישור" });
    press(within(bar).getByRole("button", { name: "אישור ופרסום" }));
    await waitFor(() => expect(mockApprove).toHaveBeenCalledWith(PENDING.id));
    expect(await within(bar).findByRole("button", { name: /המשרה פורסמה/ })).toBeInTheDocument();
    await waitFor(
      () => expect(screen.queryByRole("region", { name: "המשרה ממתינה לאישור" })).not.toBeInTheDocument(),
      HOLD_WAIT,
    );
  });

  it("rejects only after confirming, then says so and leaves", async () => {
    mockReject.mockResolvedValue(undefined);
    renderPage();
    const bar = await screen.findByRole("region", { name: "המשרה ממתינה לאישור" });
    fireEvent.click(within(bar).getByRole("button", { name: "דחייה" }));
    expect(mockReject).not.toHaveBeenCalled();
    const dialog = await screen.findByRole("dialog", { name: "דחיית המשרה" });
    expect(dialog).toHaveTextContent("תישלח אליה הודעה במייל");
    fireEvent.click(within(dialog).getByRole("button", { name: "דחיית המשרה" }));
    await waitFor(() => expect(mockReject).toHaveBeenCalledWith(PENDING.id));
    expect(await within(bar).findByText("המשרה נדחתה")).toBeInTheDocument();
    await waitFor(
      () => expect(screen.queryByRole("region", { name: "המשרה ממתינה לאישור" })).not.toBeInTheDocument(),
      HOLD_WAIT,
    );
  });

  it("says inline what failed, with a retry that approves again", async () => {
    mockApprove.mockRejectedValueOnce(axiosError(500)).mockResolvedValueOnce({ ...PENDING, status: "PUBLISHED" });
    renderPage();
    const bar = await screen.findByRole("region", { name: "המשרה ממתינה לאישור" });
    press(within(bar).getByRole("button", { name: "אישור ופרסום" }));
    const alert = await within(bar).findByRole("alert");
    expect(alert).toHaveTextContent("השינוי לא נשמר. בדקו את החיבור.");
    fireEvent.click(within(alert).getByRole("button", { name: "נסו שוב" }));
    await waitFor(() => expect(mockApprove).toHaveBeenCalledTimes(2));
  });

  it("offers no retry when the job was already decided", async () => {
    mockApprove.mockRejectedValue(axiosError(400));
    renderPage();
    const bar = await screen.findByRole("region", { name: "המשרה ממתינה לאישור" });
    press(within(bar).getByRole("button", { name: "אישור ופרסום" }));
    const alert = await within(bar).findByRole("alert");
    expect(alert).toHaveTextContent("כבר הוחלט על המשרה הזו. רעננו את הדף.");
    expect(within(alert).queryByRole("button")).not.toBeInTheDocument();
  });
});
