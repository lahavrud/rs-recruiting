import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { Link, MemoryRouter, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import "@/i18n";
import { resetJobCountsCache } from "@/hooks/useJobCounts";
import AdminJobPage from "@/pages/admin/job/AdminJobPage";
import type { ApplicationWithDetails } from "@/types/candidates";
import { ApplicationStatus } from "@/types/enums";

const { mockGetApplications, mockGetApplication, mockUpdateStatus, mockGetJob, mockCounts, mockToast } =
  vi.hoisted(() => ({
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
  getDeclineEmailPreview: vi
    .fn()
    .mockResolvedValue({ to: "1@example.com", subject: "עדכון", html_body: "<p>x</p>", decline_emailed_at: null }),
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

function app(id: number, name: string, status: ApplicationStatus): ApplicationWithDetails {
  return {
    id,
    job_id: 7,
    candidate_id: id * 10,
    status,
    created_at: "2026-12-10T08:00:00Z",
    updated_at: "2026-12-10T08:00:00Z",
    admin_notes: null,
    salary_expectations: "10,000",
    service_concept: null,
    strength: "רגוע תחת לחץ",
    growth_area: null,
    pushed_by_admin_id: null,
    candidate: {
      id: id * 10,
      full_name: name,
      email: `${id}@example.com`,
      phone: "0500000000",
      linkedin_url: null,
      resume_path: "resumes/a.pdf",
    },
    job: { id: 7, title: "משרה" },
  } as unknown as ApplicationWithDetails;
}

const APPS = [
  app(1, "דנה אחת", ApplicationStatus.PENDING_ADMIN_REVIEW),
  app(2, "רוני שתיים", ApplicationStatus.PENDING_ADMIN_REVIEW),
  app(3, "אבי שלוש", ApplicationStatus.PENDING_CONTACT),
  app(4, "גיל ארבע", ApplicationStatus.IN_ADMIN_REVIEW),
];

function renderPage(url = "/admin/jobs/7") {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route path="/admin/jobs/:jobId" element={<AdminJobPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

function stubMatchMedia(wide: boolean) {
  window.matchMedia = ((q: string) => ({
    matches: wide,
    media: q,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  })) as unknown as typeof window.matchMedia;
}

/** A real press: the pointer goes down first, so the button's arming delay does not apply. */
function press(el: HTMLElement) {
  fireEvent.pointerDown(el);
  fireEvent.click(el);
}

/** Shows the URL's query and a system-Back button, for the URL-sync tests. */
function UrlProbe() {
  const { search } = useLocation();
  const navigate = useNavigate();
  return (
    <>
      <output data-testid="search">{search}</output>
      <button type="button" onClick={() => navigate(-1)}>
        system-back
      </button>
    </>
  );
}

function renderWithProbe(url = "/admin/jobs/7") {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <UrlProbe />
      <Routes>
        <Route path="/admin/jobs/:jobId" element={<AdminJobPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

const SECOND_MS = 1000;
/** A button ignores presses for a moment after it appears (ActionButton's ARM_MS), unless the pointer went down. */
const ARMED_MS = 450;

/** What a screen reader would be told: the text of the page's live region (not the loading skeletons, which are named). */
function liveText() {
  return screen
    .queryAllByRole("status")
    .filter((el) => !el.hasAttribute("aria-label"))
    .map((el) => el.textContent ?? "")
    .join("");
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
  stubMatchMedia(true);
  mockGetApplications.mockResolvedValue({ items: APPS, next_cursor: null });
  mockGetApplication.mockResolvedValue(APPS[0]);
  mockGetJob.mockResolvedValue({ id: 7, title: "מנהל מתקנים", location: "תל אביב", company_id: 1 });
  mockCounts.mockResolvedValue([
    { job_id: 7, title: "מנהל מתקנים", company_name: "חברה א", job_status: "PUBLISHED", counts: { PENDING_ADMIN_REVIEW: 2, PENDING_CONTACT: 1, IN_ADMIN_REVIEW: 1 }, new_candidates: [] },
    { job_id: 8, title: "משרה אחרת", company_name: "חברה ב", job_status: "PUBLISHED", counts: { PENDING_ADMIN_REVIEW: 1 }, new_candidates: [] },
  ]);
  mockUpdateStatus.mockImplementation((id: number, body: { status: ApplicationStatus }) =>
    Promise.resolve({ id, status: body.status, updated_at: "2026-12-21T10:00:00Z" }),
  );
});

describe("AdminJobPage", () => {
  it("renders the stage column and a skeleton before the data arrives", async () => {
    mockGetApplications.mockReturnValue(new Promise(() => undefined));
    renderPage();
    expect(screen.getByRole("button", { name: /לשיחה/ })).toBeInTheDocument();
    expect(screen.getAllByRole("status", { name: "טוען…" }).length).toBeGreaterThan(0);
    // the job header fills in from the counts as soon as they land
    expect(await screen.findByText("חברה א")).toBeInTheDocument();
  });

  it("opens the stage and candidate named in the query params", async () => {
    renderPage("/admin/jobs/7?stage=PENDING_CONTACT&candidate=3");
    const page = await screen.findByRole("article", { name: "אבי שלוש" });
    // The job is the page's one h1; the candidate is the h2 under it.
    const name = within(page).getByRole("heading", { level: 2, name: "אבי שלוש" });
    // The name takes its own direction, so a Latin name's punctuation stays where it was typed.
    expect(within(name).getByText("אבי שלוש")).toHaveAttribute("dir", "auto");
    expect(screen.getAllByRole("heading", { level: 1 }).map((h) => h.textContent)).toEqual(["מנהל מתקנים"]);
    expect(screen.getByRole("button", { name: /לשיחה/, expanded: true })).toBeInTheDocument();
    expect(screen.queryByText("דנה אחת")).not.toBeInTheDocument();
  });

  it("the candidate's page cannot scroll the desk sideways: it sits in a sideways clip that is no scroll container, so the decision stays sticky", async () => {
    renderPage("/admin/jobs/7?candidate=1");
    const page = await screen.findByRole("article", { name: "דנה אחת" });
    const desk = page.closest(".overflow-y-auto");
    const clip = page.closest(".overflow-x-clip");
    expect(desk).not.toBeNull();
    expect(clip).not.toBeNull();
    expect(desk?.contains(clip)).toBe(true);
    // Nothing between the page and the desk scrolls on its own: sticky would pin to it instead of the desk.
    for (let el = page.parentElement; el && el !== desk; el = el.parentElement) {
      expect(el.className).not.toMatch(/overflow-(x-|y-)?(auto|scroll|hidden)\b/);
    }
  });

  it("defaults to the first stage with candidates and opens the first one", async () => {
    renderPage();
    expect(await screen.findByRole("article", { name: "דנה אחת" })).toBeInTheDocument();
  });

  it("approves a CV, confirms on the button, offers undo, then moves on to the next candidate", async () => {
    renderPage();
    const page = await screen.findByRole("article", { name: "דנה אחת" });
    press(within(page).getByRole("button", { name: "אישור לשיחה" }));
    await waitFor(() =>
      expect(mockUpdateStatus).toHaveBeenCalledWith(1, { status: ApplicationStatus.PENDING_CONTACT }),
    );
    expect(await within(page).findByRole("button", { name: /האישור נרשם/ })).toBeInTheDocument();
    expect(liveText()).toBe("האישור נרשם");
    expect(mockToast.info).toHaveBeenCalledWith("אישור לשיחה נרשם: דנה אחת", expect.any(Number), expect.objectContaining({ label: "ביטול" }));
    // after the hold the page advances by itself
    expect(await screen.findByRole("article", { name: "רוני שתיים" }, { timeout: 3 * SECOND_MS })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "אישור לשיחה" })).toBeInTheDocument();
  });

  it("undoes an approval by moving the application back, only if it is still where the approval put it", async () => {
    renderPage();
    const page = await screen.findByRole("article", { name: "דנה אחת" });
    press(within(page).getByRole("button", { name: "אישור לשיחה" }));
    await waitFor(() => expect(mockToast.info).toHaveBeenCalled());
    const action = mockToast.info.mock.calls[0][2];
    await action.onClick();
    expect(mockUpdateStatus).toHaveBeenLastCalledWith(1, {
      status: ApplicationStatus.PENDING_ADMIN_REVIEW,
      expected_status: ApplicationStatus.PENDING_CONTACT,
      notify_candidate: false,
    });
    expect(await screen.findByRole("article", { name: "דנה אחת" })).toBeInTheDocument();
  });

  it("says quietly that nothing was undone when the application has changed since (409)", async () => {
    renderPage();
    const page = await screen.findByRole("article", { name: "דנה אחת" });
    press(within(page).getByRole("button", { name: "אישור לשיחה" }));
    await waitFor(() => expect(mockToast.info).toHaveBeenCalled());
    mockUpdateStatus.mockRejectedValueOnce(Object.assign(new Error("conflict"), { isAxiosError: true, response: { status: 409 } }));
    await mockToast.info.mock.calls[0][2].onClick();
    await waitFor(() => expect(mockToast.info).toHaveBeenCalledWith("המועמדות כבר השתנתה, אין מה לבטל."));
    expect(mockToast.error).not.toHaveBeenCalled();
  });

  it("retries the action that failed: a failed decline is declined again, not approved", async () => {
    mockUpdateStatus.mockRejectedValueOnce(new Error("network"));
    renderPage();
    const page = await screen.findByRole("article", { name: "דנה אחת" });
    fireEvent.click(within(page).getByRole("button", { name: "דחייה" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "דחייה ושליחת מייל" }));
    const alert = await within(page).findByRole("alert");
    fireEvent.click(within(alert).getByRole("button", { name: "נסו שוב" }));
    await waitFor(() => expect(mockUpdateStatus).toHaveBeenCalledTimes(2));
    expect(mockUpdateStatus).toHaveBeenLastCalledWith(1, {
      status: ApplicationStatus.REJECTED_BY_ADMIN,
      expected_status: ApplicationStatus.PENDING_ADMIN_REVIEW,
      notify_candidate: true,
    });
  });

  it("switching job opens the new job's first candidate and none of the old job's remain", async () => {
    mockGetApplications.mockImplementation((q: { job_id: number }) =>
      Promise.resolve(
        q.job_id === 7
          ? { items: APPS, next_cursor: null }
          : { items: [{ ...app(9, "זיו תשע", ApplicationStatus.PENDING_ADMIN_REVIEW), job_id: 8 }], next_cursor: null },
      ),
    );
    render(
      <MemoryRouter initialEntries={["/admin/jobs/7"]}>
        <Link to="/admin/jobs/8">go8</Link>
        <Routes>
          <Route path="/admin/jobs/:jobId" element={<AdminJobPage />} />
        </Routes>
      </MemoryRouter>,
    );
    await screen.findByRole("article", { name: "דנה אחת" });
    fireEvent.click(screen.getByText("go8"));
    expect(await screen.findByRole("article", { name: "זיו תשע" })).toBeInTheDocument();
    expect(screen.queryByText("דנה אחת")).not.toBeInTheDocument();
  });

  it("retries 'company dropped' as that action, not as the primary one", async () => {
    mockGetApplications.mockResolvedValue({
      items: [app(6, "שי שש", ApplicationStatus.APPROVED_BY_ADMIN)],
      next_cursor: null,
    });
    mockUpdateStatus.mockRejectedValueOnce(new Error("network"));
    renderPage("/admin/jobs/7?stage=company&candidate=6");
    const page = await screen.findByRole("article", { name: "שי שש" });
    await new Promise((r) => setTimeout(r, ARMED_MS));
    press(within(page).getByRole("button", { name: "החברה לא המשיכה" }));
    const alert = await within(page).findByRole("alert");
    fireEvent.click(within(alert).getByRole("button", { name: "נסו שוב" }));
    await waitFor(() => expect(mockUpdateStatus).toHaveBeenCalledTimes(2));
    expect(mockUpdateStatus.mock.calls[1]).toEqual([6, { status: ApplicationStatus.REJECTED_BY_COMPANY }]);
  });

  it("announces nothing while the request is pending, then the done label once the server accepted", async () => {
    let accept!: () => void;
    mockUpdateStatus.mockImplementationOnce(
      (id: number, body: { status: ApplicationStatus }) =>
        new Promise((r) => {
          accept = () => r({ id, status: body.status, updated_at: "x" });
        }),
    );
    renderPage();
    const page = await screen.findByRole("article", { name: "דנה אחת" });
    press(within(page).getByRole("button", { name: "אישור לשיחה" }));
    await waitFor(() => expect(mockUpdateStatus).toHaveBeenCalled());
    expect(liveText()).toBe("");
    await act(async () => accept());
    await waitFor(() => expect(liveText()).toBe("האישור נרשם"));
  });

  it("announces nothing when the request fails", async () => {
    mockUpdateStatus.mockRejectedValueOnce(new Error("network"));
    renderPage();
    const page = await screen.findByRole("article", { name: "דנה אחת" });
    press(within(page).getByRole("button", { name: "אישור לשיחה" }));
    await within(page).findByRole("alert");
    expect(liveText()).toBe("");
  });

  it("announces the action that was pressed (company dropped), not the primary one", async () => {
    mockGetApplications.mockResolvedValue({
      items: [app(6, "שי שש", ApplicationStatus.APPROVED_BY_ADMIN)],
      next_cursor: null,
    });
    renderPage("/admin/jobs/7?stage=company&candidate=6");
    const page = await screen.findByRole("article", { name: "שי שש" });
    await new Promise((r) => setTimeout(r, ARMED_MS));
    press(within(page).getByRole("button", { name: "החברה לא המשיכה" }));
    await waitFor(() => expect(liveText()).toBe("הרישום נשמר"));
  });

  it("announces a successful decline", async () => {
    renderPage();
    const page = await screen.findByRole("article", { name: "דנה אחת" });
    fireEvent.click(within(page).getByRole("button", { name: "דחייה" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "דחייה ושליחת מייל" }));
    await waitFor(() => expect(liveText()).toBe("המועמדות נדחתה"));
  });

  it("keeps the admin where they are when a late answer arrives after they opened someone else", async () => {
    let resolve!: (v: unknown) => void;
    mockUpdateStatus.mockReturnValueOnce(new Promise((r) => (resolve = r)));
    renderPage();
    const page = await screen.findByRole("article", { name: "דנה אחת" });
    press(within(page).getByRole("button", { name: "אישור לשיחה" }));
    fireEvent.click(screen.getByRole("button", { name: /רוני שתיים/ }));
    resolve({ id: 1, status: ApplicationStatus.PENDING_CONTACT, updated_at: "2026-12-21T10:00:00Z" });
    await new Promise((r) => setTimeout(r, 1200));
    expect(screen.getByRole("article", { name: "רוני שתיים" })).toBeInTheDocument();
  });

  it("ignores a press in the first moments after a button appears, unless the pointer went down", async () => {
    // The guard reads performance.now(). On a loaded runner the page can take longer than ARM_MS
    // to appear, so the click must not depend on the real clock: hold it at a time before the
    // button mounted, which keeps the click inside the window.
    const beforeMount = performance.now();
    renderPage();
    const page = await screen.findByRole("article", { name: "דנה אחת" });
    const now = vi.spyOn(performance, "now").mockReturnValue(beforeMount);
    try {
      fireEvent.click(within(page).getByRole("button", { name: "אישור לשיחה" }));
    } finally {
      now.mockRestore();
    }
    expect(mockUpdateStatus).not.toHaveBeenCalled();
  });

  it("asks for confirmation, naming the rejection email, before declining", async () => {
    renderPage();
    const page = await screen.findByRole("article", { name: "דנה אחת" });
    fireEvent.click(within(page).getByRole("button", { name: "דחייה" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/המועמדות של דנה אחת תעבור לסגורות/)).toBeInTheDocument();
    expect(within(dialog).getByText(/יישלח אל 1@example.com מיד עם הדחייה/)).toBeInTheDocument();
    expect(mockUpdateStatus).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: "דחייה ושליחת מייל" }));
    await waitFor(() =>
      expect(mockUpdateStatus).toHaveBeenCalledWith(1, {
        status: ApplicationStatus.REJECTED_BY_ADMIN,
        expected_status: ApplicationStatus.PENDING_ADMIN_REVIEW,
        notify_candidate: true,
      }),
    );
  });

  it("shows an inline error with a separate retry when the update fails", async () => {
    mockUpdateStatus.mockRejectedValueOnce(new Error("network"));
    renderPage();
    const page = await screen.findByRole("article", { name: "דנה אחת" });
    press(within(page).getByRole("button", { name: "אישור לשיחה" }));
    const alert = await within(page).findByRole("alert");
    expect(alert).toHaveTextContent("השינוי לא נשמר. בדקו את החיבור.");
    expect(alert).not.toHaveTextContent("ונסו שוב");
    expect(mockToast.error).not.toHaveBeenCalled();
    fireEvent.click(within(alert).getByRole("button", { name: "נסו שוב" }));
    await waitFor(() => expect(mockUpdateStatus).toHaveBeenCalledTimes(2));
  });

  it("opens the job switcher with the other open jobs", async () => {
    renderPage();
    await screen.findByRole("article", { name: "דנה אחת" });
    fireEvent.click(screen.getByRole("button", { name: /החלפת משרה/ }));
    const switcher = await screen.findByRole("dialog", { name: "משרות" });
    expect(within(switcher).getByRole("link", { name: /משרה אחרת/ })).toHaveAttribute("href", "/admin/jobs/8");
  });

  it("on a phone shows the stages first, then the candidate, and back", async () => {
    stubMatchMedia(false);
    renderPage();
    const row = await screen.findByRole("button", { name: /דנה אחת/ });
    expect(screen.queryByRole("article")).not.toBeInTheDocument();
    fireEvent.click(row);
    const page = await screen.findByRole("article", { name: "דנה אחת" });
    fireEvent.click(within(page).getByRole("button", { name: "כל השלבים" }));
    await waitFor(() => expect(screen.queryByRole("article")).not.toBeInTheDocument());
  });

  it("scrolls the desk back to the top when the next candidate opens", async () => {
    renderPage();
    const page = await screen.findByRole("article", { name: "דנה אחת" });
    const desk = page.closest<HTMLElement>(".overflow-y-auto")!;
    desk.scrollTop = 306;
    press(within(page).getByRole("button", { name: "אישור לשיחה" }));
    await screen.findByRole("article", { name: "רוני שתיים" }, { timeout: 3 * SECOND_MS });
    expect(desk.scrollTop).toBe(0);
  });

  it("URL: a phone's row click pushes an entry, 'all stages' and system Back both return to the stages", async () => {
    stubMatchMedia(false);
    renderWithProbe();
    fireEvent.click(await screen.findByRole("button", { name: /דנה אחת/ }));
    await screen.findByRole("article", { name: "דנה אחת" });
    expect(screen.getByTestId("search")).toHaveTextContent("candidate=1");
    fireEvent.click(screen.getByRole("button", { name: "system-back" }));
    await waitFor(() => expect(screen.queryByRole("article")).not.toBeInTheDocument());
    expect(screen.getByTestId("search")).not.toHaveTextContent("candidate");
    // open again, then leave with the page's own button: it pops the entry it pushed
    fireEvent.click(await screen.findByRole("button", { name: /רוני שתיים/ }));
    const page = await screen.findByRole("article", { name: "רוני שתיים" });
    fireEvent.click(within(page).getByRole("button", { name: "כל השלבים" }));
    await waitFor(() => expect(screen.queryByRole("article")).not.toBeInTheDocument());
    expect(screen.getByTestId("search")).not.toHaveTextContent("candidate");
  });

  it("URL: 'back' after the system Back stays inside the job", async () => {
    stubMatchMedia(false);
    renderWithProbe("/admin/jobs/7?stage=PENDING_ADMIN_REVIEW");
    fireEvent.click(await screen.findByRole("button", { name: /דנה אחת/ }));
    await screen.findByRole("article", { name: "דנה אחת" });
    fireEvent.click(screen.getByRole("button", { name: "system-back" }));
    await waitFor(() => expect(screen.queryByRole("article")).not.toBeInTheDocument());
    // a candidate opened from a deep link (not pushed by us): the in-page back replaces, it never navigates out
    fireEvent.click(await screen.findByRole("button", { name: /רוני שתיים/ }));
    await screen.findByRole("article", { name: "רוני שתיים" });
    fireEvent.click(screen.getByRole("button", { name: "system-back" }));
    await waitFor(() => expect(screen.queryByRole("article")).not.toBeInTheDocument());
    expect(screen.getByTestId("search")).toHaveTextContent("stage=PENDING_ADMIN_REVIEW");
  });

  it("URL: a deep link keeps the place, and an unknown candidate is fetched once", async () => {
    mockGetApplication.mockResolvedValue({ ...app(99, "נועה תשעים", ApplicationStatus.PENDING_ADMIN_REVIEW) });
    renderWithProbe("/admin/jobs/7?stage=new&candidate=99");
    expect(await screen.findByRole("article", { name: "נועה תשעים" })).toBeInTheDocument();
    expect(mockGetApplication).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("search")).toHaveTextContent("candidate=99");
  });

  it("phone: the bar shows the confirmation until the next card is in, never the old candidate's next action", async () => {
    stubMatchMedia(false);
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /דנה אחת/ }));
    await screen.findByRole("article", { name: "דנה אחת" });
    const bar = () => document.querySelector<HTMLElement>(".fixed.bottom-0");
    const labels: string[] = [];
    const record = () => {
      const label = bar()?.querySelector("button")?.textContent?.trim() ?? "";
      const card = screen.queryByRole("article", { name: "רוני שתיים" }) ? "next" : "first";
      const entry = `${card}:${label}`;
      if (labels.at(-1) !== entry) labels.push(entry);
    };
    const observer = new MutationObserver(record);
    observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
    record();
    await new Promise((r) => setTimeout(r, ARMED_MS));
    press(bar()!.querySelector("button")!);
    await waitFor(() => expect(labels.at(-1)).toBe("next:אישור לשיחה"), { timeout: 4 * SECOND_MS });
    observer.disconnect();
    expect(labels.some((l) => l.includes("העברה לבדיקה"))).toBe(false);
    // while the first card is still showing, the bar only ever shows its own button or its confirmation
    expect(labels.filter((l) => l.startsWith("first:")).every((l) => /אישור לשיחה|האישור נרשם/.test(l))).toBe(true);
    // once the next card is showing, the confirmation is not replaced by anything but that card's action
    const nextLabels = labels.filter((l) => l.startsWith("next:"));
    expect(nextLabels.at(-1)).toBe("next:אישור לשיחה");
    expect(nextLabels.every((l) => /האישור נרשם|אישור לשיחה/.test(l))).toBe(true);
  });

  it("says the job was not found, with a way back, when the job does not exist", async () => {
    mockGetJob.mockRejectedValue(Object.assign(new Error("nf"), { isAxiosError: true, response: { status: 404 } }));
    renderPage("/admin/jobs/999");
    const h1 = await screen.findByRole("heading", { level: 1, name: "המשרה לא נמצאה" });
    await waitFor(() => expect(h1).toHaveFocus());
    expect(document.title).toBe("המשרה לא נמצאה — RS Recruiting");
    expect(screen.getByRole("link", { name: "כל המשרות" })).toHaveAttribute("href", "/admin");
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("keeps the retry error for a failed load that is not a 404", async () => {
    mockGetJob.mockRejectedValue(new Error("network"));
    renderPage();
    expect(await screen.findByRole("alert")).toHaveTextContent("לא הצלחנו לטעון את המשרה");
    expect(screen.queryByRole("heading", { name: "המשרה לא נמצאה" })).not.toBeInTheDocument();
  });

  it("titles the load error like any admin page: a visible h1, focused, with the document title", async () => {
    mockGetJob.mockRejectedValue(new Error("network"));
    renderPage();
    await screen.findByRole("alert");
    // The counts row already names the job, so the title is the job's, as it was while loading.
    const h1 = screen.getByRole("heading", { level: 1, name: "מנהל מתקנים" });
    expect(h1).not.toHaveClass("sr-only");
    await waitFor(() => expect(h1).toHaveFocus());
    expect(document.title).toBe("מנהל מתקנים — RS Recruiting");
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
  });

  it("holds the state line with the question during the confirmation", async () => {
    renderPage();
    const page = await screen.findByRole("article", { name: "דנה אחת" });
    expect(within(page).getByText("קורות חיים חדשים")).toBeInTheDocument();
    press(within(page).getByRole("button", { name: "אישור לשיחה" }));
    await within(page).findByRole("button", { name: /האישור נרשם/ });
    expect(within(page).getByText("קורות חיים חדשים")).toBeInTheDocument();
    expect(within(page).queryByText("מחכה לשיחה")).not.toBeInTheDocument();
  });

  it("keeps the decline announcement after the declined page has faded out", async () => {
    renderPage();
    const page = await screen.findByRole("article", { name: "דנה אחת" });
    fireEvent.click(within(page).getByRole("button", { name: "דחייה" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "דחייה ושליחת מייל" }));
    await waitFor(() => expect(liveText()).toBe("המועמדות נדחתה"));
    // the page moves on to the next candidate; the region is not part of that page
    await screen.findByRole("article", { name: "רוני שתיים" });
    expect(screen.queryByRole("article", { name: "דנה אחת" })).not.toBeInTheDocument();
    expect(liveText()).toBe("המועמדות נדחתה");
  });

  it("shows a calm line, not a blank desk, for a candidate id that is not in this job", async () => {
    mockGetApplication.mockRejectedValue(Object.assign(new Error("nf"), { isAxiosError: true, response: { status: 404 } }));
    renderPage("/admin/jobs/7?stage=new&candidate=999");
    expect(await screen.findByText("לא מצאנו את המועמדות הזו במשרה")).toBeInTheDocument();
    expect(screen.queryByRole("article")).not.toBeInTheDocument();
    expect(screen.queryByRole("status", { name: "טוען…" })).not.toBeInTheDocument();
  });

  it("offers a retry, not the not-found line, when the candidate fetch fails without an answer", async () => {
    mockGetApplication.mockRejectedValueOnce(Object.assign(new Error("net"), { isAxiosError: true, code: "ERR_NETWORK" }));
    renderPage("/admin/jobs/7?stage=new&candidate=999");
    const alert = await screen.findByText("לא הצלחנו לטעון את המועמדות. בדקו את החיבור לאינטרנט.");
    expect(screen.queryByText("לא מצאנו את המועמדות הזו במשרה")).not.toBeInTheDocument();
    mockGetApplication.mockResolvedValueOnce(app(999, "דנה נטעמה", ApplicationStatus.PENDING_ADMIN_REVIEW));
    fireEvent.click(within(alert.closest("[role=alert]") as HTMLElement).getByRole("button"));
    expect(await screen.findByRole("article", { name: "דנה נטעמה" })).toBeInTheDocument();
    expect(mockGetApplication).toHaveBeenCalledTimes(2);
  });

  it("says something went wrong, not to check the connection, for a server error, and offers the way back on a phone", async () => {
    stubMatchMedia(false);
    mockGetApplication.mockRejectedValue(Object.assign(new Error("5xx"), { isAxiosError: true, response: { status: 503 } }));
    renderPage("/admin/jobs/7?stage=new&candidate=999");
    expect(await screen.findByText("לא הצלחנו לטעון את המועמדות.")).toBeInTheDocument();
    expect(screen.queryByText(/בדקו את החיבור לאינטרנט/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "נסו שוב" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "כל השלבים" }));
    expect(await screen.findByRole("button", { name: /לשיחה/ })).toBeInTheDocument();
  });

  it("gives the network-error state a way back to the stages on a phone too", async () => {
    stubMatchMedia(false);
    mockGetApplication.mockRejectedValue(Object.assign(new Error("net"), { isAxiosError: true, code: "ERR_NETWORK" }));
    renderPage("/admin/jobs/7?stage=new&candidate=999");
    expect(await screen.findByText("לא הצלחנו לטעון את המועמדות. בדקו את החיבור לאינטרנט.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "כל השלבים" })).toBeInTheDocument();
  });

  it("gives a way back to the stages when the candidate is not found on a phone", async () => {
    stubMatchMedia(false);
    mockGetApplication.mockRejectedValue(Object.assign(new Error("nf"), { isAxiosError: true, response: { status: 404 } }));
    renderPage("/admin/jobs/7?stage=new&candidate=999");
    await screen.findByText("לא מצאנו את המועמדות הזו במשרה");
    fireEvent.click(screen.getByRole("button", { name: "כל השלבים" }));
    expect(await screen.findByRole("button", { name: /לשיחה/ })).toBeInTheDocument();
    expect(screen.queryByText("לא מצאנו את המועמדות הזו במשרה")).not.toBeInTheDocument();
  });

  it("treats a candidate that belongs to another job as not found", async () => {
    mockGetApplication.mockResolvedValue({ ...app(50, "זר זרה", ApplicationStatus.PENDING_ADMIN_REVIEW), job_id: 8 });
    renderPage("/admin/jobs/7?stage=new&candidate=50");
    expect(await screen.findByText("לא מצאנו את המועמדות הזו במשרה")).toBeInTheDocument();
    expect(screen.queryByText("זר זרה")).not.toBeInTheDocument();
  });

  it("never leaves the desk blank between the skeleton and the first candidate", async () => {
    const blanks: string[] = [];
    const check = () => {
      const desk = document.querySelector("[class*='overflow-y-auto']:not(aside)");
      if (!desk) return;
      const filled = desk.querySelector("[role='status'][aria-label], article");
      if (!filled) blanks.push(desk.innerHTML.slice(0, 80));
    };
    const observer = new MutationObserver(check);
    observer.observe(document.body, { childList: true, subtree: true });
    renderPage();
    await screen.findByRole("article", { name: "דנה אחת" });
    await new Promise((r) => setTimeout(r, 100));
    observer.disconnect();
    expect(blanks).toEqual([]);
  });

  it("the stage indicator is in the open stage's header only, and moves when another stage opens", async () => {
    renderPage();
    await screen.findByRole("article", { name: "דנה אחת" });
    const inHead = (key: string) => document.querySelector(`[data-stage-head=${key}] [data-indicator=stage]`);
    expect(document.querySelectorAll("[data-indicator=stage]")).toHaveLength(1);
    expect(inHead("new")).not.toBeNull();
    fireEvent.click(document.querySelector("[data-stage-head=contact]") as HTMLElement);
    await waitFor(() => expect(inHead("contact")).not.toBeNull());
    expect(inHead("new")).toBeNull();
    expect(document.querySelectorAll("[data-indicator=stage]")).toHaveLength(1);
  });
});
