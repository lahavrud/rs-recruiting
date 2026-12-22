import { render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import "@/i18n";
import { resetJobCountsCache } from "@/hooks/useJobCounts";
import AdminHomePage from "@/pages/admin/home/AdminHomePage";
import { getJobApplicationCounts } from "@/services/adminJobs";
import type { JobApplicationCounts } from "@/types/jobs";

vi.mock("@/services/adminJobs", () => ({ getJobApplicationCounts: vi.fn() }));
vi.mock("@/hooks/useToast", () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn() }),
}));

const DAY_MS = 86_400_000;
const isoDaysAgo = (d: number) => new Date(Date.now() - d * DAY_MS).toISOString();

function job(over: Partial<JobApplicationCounts>): JobApplicationCounts {
  return {
    job_id: 1,
    title: "משרה",
    job_status: "PUBLISHED",
    company_name: "חברה",
    counts: {},
    new_candidates: [],
    ...over,
  };
}

const JOBS: JobApplicationCounts[] = [
  job({
    job_id: 7,
    title: "מנהל מבצעי ביטחון",
    company_name: "שריון",
    counts: { PENDING_ADMIN_REVIEW: 2, PENDING_CONTACT: 1, APPROVED_BY_ADMIN: 1, OFFER: 1 },
    new_candidates: [
      { application_id: 71, candidate_id: 1, full_name: "רוני שפירא", applied_at: isoDaysAgo(4) },
      { application_id: 72, candidate_id: 2, full_name: "ליאת פרץ", applied_at: isoDaysAgo(0) },
    ],
  }),
  job({ job_id: 8, title: "רכז בטיחות אש", counts: { IN_ADMIN_REVIEW: 2 } }),
  job({ job_id: 9, title: "טכנאי מיזוג", counts: { INTERVIEWING: 1 } }),
  job({ job_id: 10, title: "משרה שנסגרה", job_status: "CLOSED", counts: { OFFER: 1 } }),
];

function renderPage() {
  return render(
    <MemoryRouter>
      <AdminHomePage />
    </MemoryRouter>,
  );
}

describe("AdminHomePage", () => {
  beforeEach(() => {
    vi.mocked(getJobApplicationCounts).mockReset();
    resetJobCountsCache();
  });

  it("lists jobs in API order, waiting jobs before quiet ones", async () => {
    vi.mocked(getJobApplicationCounts).mockResolvedValue(JOBS);
    renderPage();
    await screen.findByText("מנהל מבצעי ביטחון");
    const titles = screen
      .getAllByRole("link")
      .map((a) => a.textContent ?? "")
      .filter((x) => /^(מנהל מבצעי ביטחון|רכז בטיחות אש|טכנאי מיזוג)/.test(x))
      .map((x) => x.replace(/(שריון|חברה)$/, ""));
    expect(titles).toEqual(["מנהל מבצעי ביטחון", "רכז בטיחות אש", "טכנאי מיזוג"]);
    // Closed jobs live under their own tab.
    expect(screen.queryByText("משרה שנסגרה")).not.toBeInTheDocument();
    expect(
      screen.getByText((_, el) => el?.tagName === "P" && /^2\s*מועמדויות חדשות/.test(el.textContent ?? "")),
    ).toBeInTheDocument();
  });

  it("links the job, its stage nodes and each waiting candidate", async () => {
    vi.mocked(getJobApplicationCounts).mockResolvedValue(JOBS);
    renderPage();
    const title = await screen.findByRole("link", { name: "מנהל מבצעי ביטחון" });
    expect(title).toHaveAttribute("href", "/admin/jobs/7");

    const roni = screen.getByRole("link", { name: /רוני שפירא/ });
    expect(roni).toHaveAttribute(
      "href",
      "/admin/jobs/7?stage=PENDING_ADMIN_REVIEW&candidate=71",
    );
    expect(within(roni).getByText("4 ימים")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /ליאת פרץ/ })).toHaveTextContent("היום");

    // Company stage sums sent + interviewing + offer (1 + 1 here).
    const company = screen.getByRole("link", { name: "הועברו לחברה: 2" });
    expect(company).toHaveAttribute("href", "/admin/jobs/7?stage=APPROVED_BY_ADMIN");
    expect(screen.getByRole("link", { name: "חדשים: 2" })).toHaveAttribute(
      "href",
      "/admin/jobs/7?stage=PENDING_ADMIN_REVIEW",
    );
  });

  it("shows closed jobs under the closed tab", async () => {
    vi.mocked(getJobApplicationCounts).mockResolvedValue(JOBS);
    renderPage();
    await screen.findByText("מנהל מבצעי ביטחון");
    screen.getByRole("button", { name: /סגורות/ }).click();
    expect(await screen.findByText("משרה שנסגרה")).toBeInTheDocument();
  });

  it("lists every non-open job under the closed tab, pending approval first and labelled", async () => {
    vi.mocked(getJobApplicationCounts).mockResolvedValue([
      ...JOBS,
      job({ job_id: 11, title: "משרה סגורה בלי מועמדים", job_status: "CLOSED" }),
      job({ job_id: 12, title: "משרה של חברה", job_status: "PENDING_APPROVAL" }),
    ]);
    renderPage();
    await screen.findByText("מנהל מבצעי ביטחון");
    expect(screen.queryByText("משרה של חברה")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /סגורות/ })).toHaveTextContent("3");

    screen.getByRole("button", { name: /סגורות/ }).click();
    const pending = await screen.findByRole("link", { name: /משרה של חברה/ });
    expect(pending).toHaveTextContent("ממתינה לאישור");
    expect(pending).toHaveAttribute("href", "/admin/jobs/12");
    const closedRow = screen.getByRole("link", { name: /משרה סגורה בלי מועמדים/ });
    expect(closedRow).not.toHaveTextContent("ממתינה לאישור");
    // The ledger's rows, not the status line's link to the waiting job.
    const order = screen
      .getAllByRole("link")
      .filter((a) => !a.closest("header"))
      .map((a) => a.getAttribute("href"))
      .filter((h) => /^\/admin\/jobs\/\d+$/.test(h ?? ""));
    expect(order).toEqual(["/admin/jobs/12", "/admin/jobs/10", "/admin/jobs/11"]);
  });

  it("says in the status line that a job waits for approval, linking to it", async () => {
    vi.mocked(getJobApplicationCounts).mockResolvedValue([
      ...JOBS,
      job({ job_id: 12, title: "משרה של חברה", job_status: "PENDING_APPROVAL" }),
    ]);
    renderPage();
    const link = await screen.findByRole("link", { name: "ומשרה אחת ממתינה לאישור" });
    expect(link).toHaveAttribute("href", "/admin/jobs/12");
    expect(link.closest("p")).toHaveTextContent(/מחכות לטיפול .*, ומשרה אחת ממתינה לאישור\.$/);
  });

  it("links several waiting jobs to the tab where they lead, even with no new candidates", async () => {
    vi.mocked(getJobApplicationCounts).mockResolvedValue([
      job({ job_id: 12, title: "משרה של חברה", job_status: "PENDING_APPROVAL" }),
      job({ job_id: 13, title: "עוד משרה של חברה", job_status: "PENDING_APPROVAL" }),
    ]);
    renderPage();
    const link = await screen.findByRole("link", { name: "ושתי משרות ממתינות לאישור" });
    expect(link).toHaveAttribute("href", "/admin?tab=closed");
    expect(link.closest("p")).toHaveTextContent("אין מועמדויות חדשות, ושתי משרות ממתינות לאישור.");
  });

  it("keeps the plain all-clear when nothing waits", async () => {
    vi.mocked(getJobApplicationCounts).mockResolvedValue([job({ job_id: 3 })]);
    renderPage();
    expect(await screen.findByText("אין מועמדויות חדשות. הכול מטופל.")).toBeInTheDocument();
  });

  it("opens the closed tab from the URL, and keeps the tab in the URL", async () => {
    vi.mocked(getJobApplicationCounts).mockResolvedValue(JOBS);
    render(
      <MemoryRouter initialEntries={["/admin?tab=closed"]}>
        <AdminHomePage />
      </MemoryRouter>,
    );
    expect(await screen.findByText("משרה שנסגרה")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /סגורות/ })).toHaveAttribute("aria-pressed", "true");
    screen.getByRole("button", { name: /פתוחות/ }).click();
    expect(await screen.findByText("מנהל מבצעי ביטחון")).toBeInTheDocument();
    expect(screen.queryByText("משרה שנסגרה")).not.toBeInTheDocument();
  });

  it("invites the next action when there are no jobs", async () => {
    vi.mocked(getJobApplicationCounts).mockResolvedValue([]);
    renderPage();
    expect(await screen.findByText("אין משרות פתוחות")).toBeInTheDocument();
    expect(screen.getByText("אין מועמדויות חדשות. הכול מטופל.")).toBeInTheDocument();
  });

  it("shows an error with retry, then recovers", async () => {
    vi.mocked(getJobApplicationCounts)
      .mockRejectedValueOnce(new Error("boom"))
      .mockResolvedValueOnce(JOBS);
    renderPage();
    const retry = await screen.findByRole("button", { name: "נסו שוב" });
    retry.click();
    await waitFor(() => expect(screen.getByText("רכז בטיחות אש")).toBeInTheDocument());
  });
});
