import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import "@/i18n";
import { resetJobCountsCache } from "@/hooks/useJobCounts";
import AdminJobPage from "@/pages/admin/job/AdminJobPage";
import type { ApplicationWithDetails } from "@/types/candidates";

const { mockGetJob, mockCounts, mockUpdate, mockApps } = vi.hoisted(() => ({
  mockGetJob: vi.fn(),
  mockCounts: vi.fn(),
  mockUpdate: vi.fn(),
  mockApps: vi.fn(),
}));

vi.mock("@/services/adminApplications", () => ({
  getApplications: mockApps,
  getApplication: vi.fn(),
  updateApplicationStatus: vi.fn(),
  getApplicationActivity: vi.fn().mockResolvedValue({ items: [], next_cursor: null }),
  getApplicationNotes: vi.fn().mockResolvedValue([]),
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "1", email: "admin@example.com", role: "ADMIN" } }) }));
vi.mock("@/services/adminJobs", () => ({
  getJob: mockGetJob,
  getJobApplicationCounts: mockCounts,
  updateJob: mockUpdate,
  deleteJob: vi.fn(),
}));
vi.mock("@/services/adminCandidates", () => ({ fetchResumeBlob: vi.fn().mockRejectedValue(new Error("no file")) }));
vi.mock("@/hooks/useToast", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }) }));

const CLOSED = {
  id: 9,
  title: "מנהל/ת מתקנים",
  location: "תל אביב",
  company_id: 1,
  company_name: "Acme Facilities Co.",
  status: "CLOSED",
  closed_at: "2026-12-14T09:00:00Z",
  can_republish: true,
  short_description: "אחזקה של קמפוס משרדים.",
  description: "ניהול צוות האחזקה.",
  requirements: [{ text: "ניסיון של 3 שנים" }],
  tags: [],
  salary_min: 0,
  salary_max: 0,
  company_has_account: false,
  company_contact: { name: "דנה כהן", email: null, phone: null },
};
const HOLD_WAIT = { timeout: 3000 };

function app(id: number, name: string): ApplicationWithDetails {
  return {
    id,
    job_id: 9,
    status: "JOB_CLOSED",
    created_at: "2026-12-10T08:00:00Z",
    candidate: { id: id * 10, full_name: name, email: `${id}@example.com`, phone: null, linkedin_url: null, resume_path: null },
    job: { id: 9, title: "משרה" },
  } as unknown as ApplicationWithDetails;
}

function Search() {
  return <output data-testid="search">{useLocation().search}</output>;
}

function renderPage(url = "/admin/jobs/9") {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <Search />
      <Routes>
        <Route path="/admin/jobs/:jobId" element={<AdminJobPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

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
  window.matchMedia = ((q: string) => ({ matches: true, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as unknown as typeof window.matchMedia;
  mockGetJob.mockResolvedValue(CLOSED);
  mockApps.mockResolvedValue({ items: [app(1, "Alexandra Worthington-Smythe Jr."), app(2, "רוני לוי")], next_cursor: null });
  mockCounts.mockResolvedValue([
    { job_id: 9, title: CLOSED.title, company_id: 1, company_name: CLOSED.company_name, job_status: "CLOSED", counts: {}, new_candidates: [], last_application_at: null, stale: false },
  ]);
});

describe("a closed job on the job page", () => {
  it("says it is closed and since when, shows what the job was, and lists the people it closed with", async () => {
    renderPage();
    const bar = await screen.findByRole("region", { name: "המשרה סגורה" });
    expect(bar).toHaveTextContent("נסגרה ב־14 בדצמבר 2026.");
    expect(within(bar).getByRole("button", { name: "פרסום מחדש" })).toBeInTheDocument();
    const details = await screen.findByRole("article", { name: "פרטי המשרה" });
    expect(details).toHaveTextContent(CLOSED.description);
    // Its candidates all closed with it: the closed stage is open, and nobody is opened for the admin.
    expect(await screen.findByRole("button", { name: /Worthington-Smythe/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /סגורים/, expanded: true })).toBeInTheDocument();
    expect(screen.getByTestId("search")).not.toHaveTextContent("candidate=");
    expect(screen.queryByText("אין קורות חיים חדשים במשרה הזו.")).toBeNull();
  });

  it("opens a candidate on a click, and brings the job's details back from the bar", async () => {
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /רוני לוי/ }));
    await waitFor(() => expect(screen.getByTestId("search")).toHaveTextContent("candidate=2"));
    expect(await screen.findByRole("heading", { level: 2, name: "רוני לוי" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "פרטי המשרה" }));
    expect(await screen.findByRole("article", { name: "פרטי המשרה" })).toBeInTheDocument();
    expect(screen.getByTestId("search")).not.toHaveTextContent("candidate=");
  });

  it("republishes: confirms on the button, then the bar leaves", async () => {
    mockUpdate.mockResolvedValue({ ...CLOSED, status: "PUBLISHED" });
    // The republish reloads the job, published by then.
    mockGetJob.mockResolvedValueOnce(CLOSED).mockResolvedValue({ ...CLOSED, status: "PUBLISHED", closed_at: null, can_republish: false });
    renderPage();
    press(await screen.findByRole("button", { name: "פרסום מחדש" }));
    expect(mockUpdate).toHaveBeenCalledWith(9, { status: "PUBLISHED" });
    // The detail is reloaded once the republish is seen (can_republish, closed_at).
    await waitFor(() => expect(mockGetJob).toHaveBeenCalledTimes(2), HOLD_WAIT);
    expect(await screen.findByText("המשרה פורסמה")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("region", { name: "המשרה סגורה" })).not.toBeInTheDocument(), HOLD_WAIT);
    // Nobody new to open on the published job: the desk keeps the job's details, never blank.
    expect(screen.getByRole("article", { name: "פרטי המשרה" })).toBeInTheDocument();
    // The keyboard stays on the page, at the open stage.
    await waitFor(() => expect(document.activeElement).toHaveAttribute("data-stage-head", "new"));
  });

  it("says a failed republish under the button and offers another try", async () => {
    mockUpdate.mockRejectedValueOnce(Object.assign(new Error("x"), { isAxiosError: true, response: { status: 500, data: {} } }));
    renderPage();
    press(await screen.findByRole("button", { name: "פרסום מחדש" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("השינוי לא נשמר");
    expect(screen.getByRole("region", { name: "המשרה סגורה" })).toBeInTheDocument();
  });

  it("offers no republish for a job with no record of being on the site when it closed (rejected, closed while waiting, or unknown)", async () => {
    mockGetJob.mockResolvedValue({ ...CLOSED, can_republish: false });
    renderPage();
    const bar = await screen.findByRole("region", { name: "המשרה סגורה" });
    expect(bar).toHaveTextContent("אין תיעוד לכך שהמשרה הייתה באתר כשנסגרה");
    expect(within(bar).queryByRole("button", { name: "פרסום מחדש" })).toBeNull();
    expect(await screen.findByRole("article", { name: "פרטי המשרה" })).toBeInTheDocument();
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it("shows no bar for a published job", async () => {
    mockGetJob.mockResolvedValue({ ...CLOSED, status: "PUBLISHED", closed_at: null });
    mockCounts.mockResolvedValue([{ job_id: 9, title: CLOSED.title, company_id: 1, company_name: CLOSED.company_name, job_status: "PUBLISHED", counts: {}, new_candidates: [], last_application_at: null, stale: false }]);
    renderPage();
    await screen.findByText(CLOSED.title, { selector: "span" });
    expect(screen.queryByRole("region", { name: "המשרה סגורה" })).toBeNull();
  });
});

describe("names on the job page keep their own direction", () => {
  it("isolates a Latin name, the company and the title, and lets a long word wrap in the stage column", async () => {
    mockGetJob.mockResolvedValue({ ...CLOSED, title: "Senior Facilities Manager." });
    renderPage();
    const name = await screen.findByText("Alexandra Worthington-Smythe Jr.");
    // On the name's own inline span, not the row: the row stays RTL.
    expect(name).toHaveAttribute("dir", "auto");
    expect(name.closest("button")).not.toHaveAttribute("dir");
    expect(name.parentElement).toHaveClass("wrap-anywhere", "min-w-0");
    const company = screen.getAllByText("Acme Facilities Co.")[0];
    expect(company).toHaveAttribute("dir", "auto");
    expect(company.closest("p")).toHaveClass("wrap-anywhere");
    expect(await screen.findByText("Senior Facilities Manager.", { selector: "header span[dir=auto]" })).toBeInTheDocument();
  });
});
