import { render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import "@/i18n";
import AdminHomePage from "@/pages/admin/home/AdminHomePage";
import { resetJobCountsCache } from "@/pages/admin/home/useJobCounts";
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
      screen.getByText((_, el) => el?.tagName === "P" && /^2\s*מועמדים חדשים/.test(el.textContent ?? "")),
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
    screen.getByRole("tab", { name: /סגורות/ }).click();
    expect(await screen.findByText("משרה שנסגרה")).toBeInTheDocument();
  });

  it("invites the next action when there are no jobs", async () => {
    vi.mocked(getJobApplicationCounts).mockResolvedValue([]);
    renderPage();
    expect(await screen.findByText("אין משרות פתוחות")).toBeInTheDocument();
    expect(screen.getByText("אין מועמדים חדשים. הכול מטופל.")).toBeInTheDocument();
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
