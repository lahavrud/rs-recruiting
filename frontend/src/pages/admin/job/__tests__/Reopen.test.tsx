import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import "@/i18n";
import { resetJobCountsCache } from "@/hooks/useJobCounts";
import AdminJobPage from "@/pages/admin/job/AdminJobPage";
import type { ApplicationWithDetails } from "@/types/candidates";
import { ApplicationStatus, JobStatus } from "@/types/enums";

const { mockGetApplications, mockGetApplication, mockUpdateStatus, mockGetJob, mockCounts, mockToast } = vi.hoisted(() => ({
  mockGetApplications: vi.fn(),
  mockGetApplication: vi.fn(),
  mockUpdateStatus: vi.fn(),
  mockGetJob: vi.fn(),
  mockCounts: vi.fn(),
  mockToast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

vi.mock("@/services/adminApplications", () => ({
  getApplications: mockGetApplications,
  getApplication: mockGetApplication,
  updateApplicationStatus: mockUpdateStatus,
  getApplicationActivity: vi.fn().mockResolvedValue({ items: [], next_cursor: null }),
  getApplicationNotes: vi.fn().mockResolvedValue([]),
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "1", email: "admin@example.com", role: "ADMIN" } }) }));
vi.mock("@/services/adminJobs", () => ({
  getJob: mockGetJob,
  getJobApplicationCounts: mockCounts,
  deleteJob: vi.fn(),
  updateJob: vi.fn(),
}));
vi.mock("@/services/adminCandidates", () => ({
  fetchResumeBlob: vi.fn().mockRejectedValue(new Error("no file in tests")),
}));
vi.mock("@/hooks/useToast", () => ({ useToast: () => mockToast }));

/** Application ids in the list below. */
const RS_DECLINED = 5;
const COMPANY_DECLINED = 6;
const WITHDRAWN = 8;
const HIRED = 9;

function app(id: number, name: string, status: ApplicationStatus): ApplicationWithDetails {
  return {
    id,
    job_id: 7,
    candidate_id: id,
    status,
    created_at: "2026-12-10T08:00:00Z",
    updated_at: "2026-12-10T08:00:00Z",
    admin_notes: null,
    salary_expectations: null,
    service_concept: null,
    strength: null,
    growth_area: null,
    pushed_by_admin_id: null,
    candidate: { id, full_name: name, email: `${id}@example.com`, phone: "0500000000", linkedin_url: null, resume_path: null },
    job: { id: 7, title: "משרה" },
  } as unknown as ApplicationWithDetails;
}

const APPS = [
  app(1, "דנה אחת", ApplicationStatus.PENDING_ADMIN_REVIEW),
  app(RS_DECLINED, "נועה חמש", ApplicationStatus.REJECTED_BY_ADMIN),
  app(COMPANY_DECLINED, "יעל שש", ApplicationStatus.REJECTED_BY_COMPANY),
  app(WITHDRAWN, "שי שמונה", ApplicationStatus.WITHDRAWN),
  app(HIRED, "טל תשע", ApplicationStatus.HIRED),
];
const HOLD_WAIT = { timeout: 3000 };

function conflict() {
  return Object.assign(new Error("conflict"), {
    isAxiosError: true,
    response: { status: 409, data: { detail: "application_status_conflict" } },
  });
}

function Search() {
  return <output data-testid="search">{useLocation().search}</output>;
}

function renderAt(candidate: number) {
  return render(
    <MemoryRouter initialEntries={[`/admin/jobs/7?stage=closed&candidate=${candidate}`]}>
      <Search />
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
  mockGetApplications.mockResolvedValue({ items: APPS, next_cursor: null });
  mockGetJob.mockResolvedValue({ id: 7, title: "מנהל מתקנים", location: "תל אביב", company_id: 1, status: JobStatus.PUBLISHED });
  mockCounts.mockResolvedValue([
    { job_id: 7, title: "מנהל מתקנים", company_name: "חברה א", job_status: "PUBLISHED", counts: { PENDING_ADMIN_REVIEW: 1 }, new_candidates: [] },
  ]);
  mockUpdateStatus.mockImplementation((id: number, body: { status: ApplicationStatus }) =>
    Promise.resolve({ id, status: body.status, updated_at: "2026-12-26T10:00:00Z" }),
  );
});

describe("reopening a declined candidate on the job page", () => {
  it("reopens RS's decline to new, only while it is still declined, and stays with the candidate", async () => {
    renderAt(RS_DECLINED);
    const page = await screen.findByRole("article", { name: "נועה חמש" });
    press(await within(page).findByRole("button", { name: "פתיחה מחדש" }));
    await waitFor(() =>
      expect(mockUpdateStatus).toHaveBeenCalledWith(RS_DECLINED, {
        status: ApplicationStatus.PENDING_ADMIN_REVIEW,
        expected_status: ApplicationStatus.REJECTED_BY_ADMIN,
      }),
    );
    expect(await within(page).findByRole("button", { name: /נפתחה מחדש/ })).toBeInTheDocument();
    expect(mockToast.info).toHaveBeenCalledWith("המועמדות נפתחה מחדש: נועה חמש", expect.any(Number), expect.objectContaining({ label: "ביטול" }));
    // After the hold the page follows the candidate into "new", where the next step is offered.
    expect(await within(page).findByRole("button", { name: "אישור לשיחה" }, HOLD_WAIT)).toBeInTheDocument();
    expect(screen.getByRole("article", { name: "נועה חמש" })).toBe(page);
    await waitFor(() => expect(screen.getByTestId("search")).toHaveTextContent(`?stage=new&candidate=${RS_DECLINED}`));
  });

  it("reopens the company's decline to the company stage", async () => {
    renderAt(COMPANY_DECLINED);
    const page = await screen.findByRole("article", { name: "יעל שש" });
    press(await within(page).findByRole("button", { name: "פתיחה מחדש" }));
    await waitFor(() =>
      expect(mockUpdateStatus).toHaveBeenCalledWith(COMPANY_DECLINED, {
        status: ApplicationStatus.APPROVED_BY_ADMIN,
        expected_status: ApplicationStatus.REJECTED_BY_COMPANY,
      }),
    );
  });

  it("undo puts the decline back without emailing the candidate again, only if nothing changed since", async () => {
    renderAt(RS_DECLINED);
    const page = await screen.findByRole("article", { name: "נועה חמש" });
    press(await within(page).findByRole("button", { name: "פתיחה מחדש" }));
    await waitFor(() => expect(mockToast.info).toHaveBeenCalled());
    await mockToast.info.mock.calls[0][2].onClick();
    expect(mockUpdateStatus).toHaveBeenLastCalledWith(RS_DECLINED, {
      status: ApplicationStatus.REJECTED_BY_ADMIN,
      expected_status: ApplicationStatus.PENDING_ADMIN_REVIEW,
      notify_candidate: false,
    });
    await waitFor(() => expect(screen.getByTestId("search")).toHaveTextContent("stage=closed"));
  });

  it("an undo refused with a 409 reads the application again", async () => {
    renderAt(RS_DECLINED);
    const page = await screen.findByRole("article", { name: "נועה חמש" });
    press(await within(page).findByRole("button", { name: "פתיחה מחדש" }));
    await waitFor(() => expect(mockToast.info).toHaveBeenCalled());
    mockUpdateStatus.mockRejectedValueOnce(conflict());
    mockGetApplication.mockResolvedValueOnce(app(RS_DECLINED, "נועה חמש", ApplicationStatus.PENDING_CONTACT));
    await mockToast.info.mock.calls[0][2].onClick();
    await waitFor(() => expect(mockGetApplication).toHaveBeenCalledWith(RS_DECLINED));
    expect(mockToast.info).toHaveBeenLastCalledWith("המועמדות כבר השתנתה, אין מה לבטל.");
  });

  it("says quietly that the candidate changed meanwhile (409), with no retry and no toast", async () => {
    mockUpdateStatus.mockRejectedValueOnce(conflict());
    renderAt(RS_DECLINED);
    const page = await screen.findByRole("article", { name: "נועה חמש" });
    press(await within(page).findByRole("button", { name: "פתיחה מחדש" }));
    const alert = await within(page).findByRole("alert");
    expect(alert).toHaveTextContent("המועמדות השתנתה בינתיים");
    expect(within(alert).queryByRole("button")).not.toBeInTheDocument();
    expect(mockToast.info).not.toHaveBeenCalled();
    expect(mockToast.error).not.toHaveBeenCalled();
    expect(mockUpdateStatus).toHaveBeenCalledTimes(1);
  });

  it("after a 409, reads the application again so the page shows its status now", async () => {
    mockUpdateStatus.mockRejectedValueOnce(conflict());
    mockGetApplication.mockResolvedValueOnce(app(RS_DECLINED, "נועה חמש", ApplicationStatus.WITHDRAWN));
    renderAt(RS_DECLINED);
    const page = await screen.findByRole("article", { name: "נועה חמש" });
    press(await within(page).findByRole("button", { name: "פתיחה מחדש" }));
    await waitFor(() => expect(mockGetApplication).toHaveBeenCalledWith(RS_DECLINED));
    // Withdrawn meanwhile: nothing to reopen any more.
    await waitFor(() => expect(within(page).queryByRole("button", { name: "פתיחה מחדש" })).not.toBeInTheDocument());
    expect(mockUpdateStatus).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["withdrawn", WITHDRAWN, "שי שמונה"],
    ["hired", HIRED, "טל תשע"],
  ])("offers no reopen for a %s candidate", async (_label, id, name) => {
    renderAt(id);
    const page = await screen.findByRole("article", { name });
    await waitFor(() => expect(mockGetJob).toHaveBeenCalled());
    expect(within(page).queryByRole("button", { name: "פתיחה מחדש" })).not.toBeInTheDocument();
  });

  it("offers no reopen once the job no longer takes candidates", async () => {
    mockGetJob.mockResolvedValue({ id: 7, title: "מנהל מתקנים", location: "תל אביב", company_id: 1, status: JobStatus.CLOSED });
    renderAt(RS_DECLINED);
    const page = await screen.findByRole("article", { name: "נועה חמש" });
    // The job has loaded once it names the page (its h1).
    await screen.findByRole("heading", { level: 1, name: "מנהל מתקנים" });
    expect(within(page).queryByRole("button", { name: "פתיחה מחדש" })).not.toBeInTheDocument();
  });
});
