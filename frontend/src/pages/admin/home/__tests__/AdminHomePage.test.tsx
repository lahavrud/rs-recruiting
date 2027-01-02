import { render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import "@/i18n";
import { resetJobCountsCache } from "@/hooks/useJobCounts";
import { resetPendingCompaniesCache } from "@/hooks/usePendingCompanies";
import AdminHomePage from "@/pages/admin/home/AdminHomePage";
import { getPendingCompanyCount } from "@/services/adminCompanies";
import { getJobApplicationCounts } from "@/services/adminJobs";
import type { JobApplicationCounts } from "@/types/jobs";
import { formatDateLong } from "@/utils/formatDate";

import { MAX_NAMES } from "../homeUtils";

vi.mock("@/services/adminJobs", () => ({ getJobApplicationCounts: vi.fn() }));
vi.mock("@/services/adminCompanies", () => ({ getPendingCompanyCount: vi.fn() }));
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
    company_id: 1,
    company_name: "חברה",
    counts: {},
    new_candidates: [],
    last_application_at: null,
    stale: false,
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
    vi.mocked(getPendingCompanyCount).mockReset().mockResolvedValue(0);
    resetJobCountsCache();
    resetPendingCompaniesCache();
  });

  it("titles the tab with the page, not the greeting, and focuses the greeting h1", async () => {
    vi.mocked(getJobApplicationCounts).mockResolvedValue(JOBS);
    renderPage();
    await screen.findByText("מנהל מבצעי ביטחון");
    expect(document.title).toBe("משרות — RS Recruiting");
    const h1 = screen.getByRole("heading", { level: 1 });
    expect(h1.textContent).not.toBe("משרות");
    expect(h1).toHaveFocus();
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
    // The name is its own direction, on an inline span inside the link.
    expect(within(roni).getByText("רוני שפירא")).toHaveAttribute("dir", "auto");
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
    // A job with nobody in a stage draws no stage strip; one that still holds someone keeps its strip.
    const strip = (href: string) => {
      const row = [...document.querySelectorAll(`a[href="${href}"]`)].map((a) => a.closest("li")).find(Boolean);
      expect(row).toBeTruthy();
      return row?.querySelector(".grid-cols-4") ?? null;
    };
    expect(strip("/admin/jobs/11")).toBeNull();
    expect(strip("/admin/jobs/12")).toBeNull();
    expect(strip("/admin/jobs/10")).not.toBeNull();
  });

  it("draws no stage key over a closed tab where no job has anyone in a stage", async () => {
    vi.mocked(getJobApplicationCounts).mockResolvedValue([
      JOBS[0],
      job({ job_id: 11, title: "משרה סגורה בלי מועמדים", job_status: "CLOSED" }),
    ]);
    renderPage();
    await screen.findByText("מנהל מבצעי ביטחון");
    screen.getByRole("button", { name: /סגורות/ }).click();
    const row = await screen.findByRole("link", { name: /משרה סגורה בלי מועמדים/ });
    const ledger = row.closest("ul")?.parentElement;
    expect(ledger?.querySelector(".grid-cols-4")).toBeNull();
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

  it("lists candidates waiting a month or more apart from the new ones, by date", async () => {
    vi.mocked(getJobApplicationCounts).mockResolvedValue([
      job({
        job_id: 29,
        title: "רכזת לוגיסטיקה",
        counts: { PENDING_ADMIN_REVIEW: 3 },
        new_candidates: [
          { application_id: 1, candidate_id: 1, full_name: "דנה כהן", applied_at: isoDaysAgo(151) },
          { application_id: 2, candidate_id: 2, full_name: "יואב לוי", applied_at: isoDaysAgo(30) },
          { application_id: 3, candidate_id: 3, full_name: "מאיה רז", applied_at: isoDaysAgo(29) },
        ],
      }),
    ]);
    renderPage();
    const maya = await screen.findByRole("link", { name: /מאיה רז/ });
    expect(maya).toHaveTextContent("29 ימים");

    const newLine = screen.getByText("חדשים:").closest("ul")!;
    const longLine = screen.getByText("ממתינים זמן רב:").closest("ul")!;
    expect(within(newLine).getAllByRole("link").map((a) => a.textContent)).toEqual([maya.textContent]);
    const dana = within(longLine).getByRole("link", { name: /דנה כהן/ });
    expect(within(longLine).getByRole("link", { name: /יואב לוי/ })).toBeInTheDocument();
    // A date, not "151 ימים"; still opens the candidate.
    expect(dana).toHaveTextContent(`מ־${formatDateLong(isoDaysAgo(151))}`);
    expect(dana).not.toHaveTextContent("ימים");
    expect(dana).toHaveAttribute("href", "/admin/jobs/29?stage=PENDING_ADMIN_REVIEW&candidate=1");

    // The status line counts only the recent one as new and names the others apart.
    expect(screen.getByRole("banner")).toHaveTextContent(
      /מועמדות חדשה אחת מחכה לטיפול במשרה אחת\. שתי מועמדויות ממתינות כבר חודש או יותר\.$/,
    );
  });

  it("caps the long-waiting line like the new one, with 'and N more'", async () => {
    vi.mocked(getJobApplicationCounts).mockResolvedValue([
      job({
        job_id: 29,
        counts: { PENDING_ADMIN_REVIEW: 6 },
        new_candidates: [40, 50, 60, 70, 80, 90].map((d, i) => ({
          application_id: i + 1,
          candidate_id: i + 1,
          full_name: `ממתין ${i + 1}`,
          applied_at: isoDaysAgo(d),
        })),
      }),
    ]);
    renderPage();
    const longLine = (await screen.findByText("ממתינים זמן רב:")).closest("ul")!;
    expect(within(longLine).getAllByRole("link")).toHaveLength(MAX_NAMES);
    expect(longLine).toHaveTextContent("ועוד שניים");
  });

  it("says no candidate is new when only long-waiting ones remain", async () => {
    vi.mocked(getJobApplicationCounts).mockResolvedValue([
      job({
        job_id: 32,
        counts: { PENDING_ADMIN_REVIEW: 1 },
        new_candidates: [
          { application_id: 1, candidate_id: 1, full_name: "דנה כהן", applied_at: isoDaysAgo(90) },
        ],
      }),
    ]);
    renderPage();
    const line = await screen.findByText("מועמדות אחת ממתינה כבר חודש או יותר.");
    // Its own line, after the first sentence (so that one never wraps mid-phrase for it).
    expect(line).toHaveClass("block");
    expect(line.closest("p")).toHaveTextContent("אין מועמדויות חדשות. מועמדות אחת ממתינה כבר חודש או יותר.");
    expect(screen.queryByText("חדשים:")).not.toBeInTheDocument();
  });

  it("names long-waiting candidates after jobs waiting for approval", async () => {
    vi.mocked(getJobApplicationCounts).mockResolvedValue([
      job({
        job_id: 32,
        new_candidates: [
          { application_id: 1, candidate_id: 1, full_name: "א", applied_at: isoDaysAgo(40) },
          { application_id: 2, candidate_id: 2, full_name: "ב", applied_at: isoDaysAgo(50) },
          { application_id: 3, candidate_id: 3, full_name: "ג", applied_at: isoDaysAgo(60) },
        ],
      }),
      job({ job_id: 12, title: "משרה של חברה", job_status: "PENDING_APPROVAL" }),
    ]);
    renderPage();
    const link = await screen.findByRole("link", { name: "ומשרה אחת ממתינה לאישור" });
    expect(link.closest("p")).toHaveTextContent(
      "אין מועמדויות חדשות, ומשרה אחת ממתינה לאישור. 3 מועמדויות ממתינות כבר חודש או יותר.",
    );
  });

  it("marks a stale job with its last application date, or none since publishing", async () => {
    const last = isoDaysAgo(75);
    vi.mocked(getJobApplicationCounts).mockResolvedValue([
      job({ job_id: 1, title: "משרה עם הגשה ישנה", counts: { INTERVIEWING: 1 }, last_application_at: last, stale: true }),
      job({ job_id: 2, title: "משרה בלי הגשות", stale: true }),
      job({ job_id: 3, title: "משרה פעילה", last_application_at: isoDaysAgo(2) }),
      // A tall row (work waiting) carries the marker too.
      job({ job_id: 4, title: "משרה עם שיחות", counts: { PENDING_CONTACT: 1 }, last_application_at: last, stale: true }),
    ]);
    renderPage();
    const old = await screen.findByRole("link", { name: /משרה עם הגשה ישנה/ });
    expect(old).toHaveTextContent(`אין הגשות חדשות מאז ${formatDateLong(last)}`);
    expect(screen.getByRole("link", { name: /משרה בלי הגשות/ })).toHaveTextContent("אין הגשות מאז פרסום המשרה");
    expect(screen.getByRole("link", { name: /משרה פעילה/ })).not.toHaveTextContent("אין הגשות");
    const tall = screen.getByRole("link", { name: "משרה עם שיחות" }).closest("li")!;
    expect(tall).toHaveTextContent(`אין הגשות חדשות מאז ${formatDateLong(last)}`);
  });

  it("keeps the plain all-clear when nothing waits", async () => {
    vi.mocked(getJobApplicationCounts).mockResolvedValue([job({ job_id: 3 })]);
    renderPage();
    expect(await screen.findByText("אין מועמדויות חדשות. הכול מטופל.")).toBeInTheDocument();
  });

  it("names one company waiting for approval on its own line, linked to the companies' pending tab", async () => {
    vi.mocked(getJobApplicationCounts).mockResolvedValue([job({ job_id: 3 })]);
    vi.mocked(getPendingCompanyCount).mockResolvedValue(1);
    renderPage();
    const link = await screen.findByRole("link", { name: "חברה אחת ממתינה לאישור" });
    // The same address the registration email links to.
    expect(link).toHaveAttribute("href", "/admin/companies?view=pending");
    expect(link.parentElement).toHaveClass("block");
    // Not "all handled": a company still waits.
    expect(link.closest("p")).toHaveTextContent("אין מועמדויות חדשות. חברה אחת ממתינה לאישור.");
  });

  it("names waiting companies after new candidates and waiting jobs, before long-waiting candidates", async () => {
    vi.mocked(getJobApplicationCounts).mockResolvedValue([
      job({
        job_id: 32,
        counts: { PENDING_ADMIN_REVIEW: 2 },
        new_candidates: [
          { application_id: 1, candidate_id: 1, full_name: "א", applied_at: isoDaysAgo(1) },
          { application_id: 2, candidate_id: 2, full_name: "ב", applied_at: isoDaysAgo(40) },
        ],
      }),
      job({ job_id: 12, title: "משרה של חברה", job_status: "PENDING_APPROVAL" }),
    ]);
    vi.mocked(getPendingCompanyCount).mockResolvedValue(3);
    renderPage();
    const link = await screen.findByRole("link", { name: "שלוש חברות ממתינות לאישור" });
    expect(link.closest("p")).toHaveTextContent(
      "מועמדות חדשה אחת מחכה לטיפול במשרה אחת, ומשרה אחת ממתינה לאישור. שלוש חברות ממתינות לאישור. מועמדות אחת ממתינה כבר חודש או יותר.",
    );
  });

  it("writes the number of waiting companies in words up to ten, then in digits", async () => {
    vi.mocked(getJobApplicationCounts).mockResolvedValue([job({ job_id: 3 })]);
    vi.mocked(getPendingCompanyCount).mockResolvedValue(2);
    const { unmount } = renderPage();
    expect(await screen.findByRole("link", { name: "שתי חברות ממתינות לאישור" })).toBeInTheDocument();
    unmount();
    resetPendingCompaniesCache();
    vi.mocked(getPendingCompanyCount).mockResolvedValue(12);
    renderPage();
    expect(await screen.findByRole("link", { name: "12 חברות ממתינות לאישור" })).toBeInTheDocument();
  });

  it("does not claim all is handled when the companies count failed to load", async () => {
    vi.mocked(getJobApplicationCounts).mockResolvedValue([job({ job_id: 3 })]);
    vi.mocked(getPendingCompanyCount).mockRejectedValue(new Error("boom"));
    renderPage();
    expect(await screen.findByText("אין מועמדויות חדשות.")).toBeInTheDocument();
    expect(screen.queryByText(/הכול מטופל/)).not.toBeInTheDocument();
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
