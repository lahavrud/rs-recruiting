import { act, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import "@/i18n";
import { LONG_WAIT_DAYS } from "@/components/admin/workspace/jobCounts";
import Sidebar from "@/components/layout/Sidebar";
import { AuthContext, type AuthContextType } from "@/contexts/AuthContext";
import { reloadJobCounts, resetJobCountsCache } from "@/hooks/useJobCounts";
import { reloadPendingCompanies, resetPendingCompaniesCache } from "@/hooks/usePendingCompanies";
import { UserRole } from "@/types/enums";

const { mockCounts, mockCompanies } = vi.hoisted(() => ({ mockCounts: vi.fn(), mockCompanies: vi.fn() }));
vi.mock("@/services/adminJobs", () => ({ getJobApplicationCounts: mockCounts }));
vi.mock("@/services/adminCompanies", () => ({ getPendingCompanyCount: mockCompanies }));

const DAY_MS = 86_400_000;
const isoDaysAgo = (d: number) => new Date(Date.now() - d * DAY_MS).toISOString();

/** One open job whose pending candidates applied the given numbers of days ago. */
const jobs = (...ages: number[]) => [
  {
    job_id: 1,
    title: "a",
    job_status: "PUBLISHED",
    counts: { PENDING_ADMIN_REVIEW: ages.length },
    new_candidates: ages.map((d, i) => ({
      application_id: i + 1,
      candidate_id: i + 1,
      full_name: `c${i}`,
      applied_at: isoDaysAgo(d),
    })),
  },
];

function renderSidebar(path = "/admin") {
  const ctx = {
    user: { id: 1, email: "a@b.c", role: UserRole.ADMIN, mfaEnabled: true },
    isAuthenticated: true,
    isInitializing: false,
    isLoggingOut: false,
    logout: vi.fn(),
  } as unknown as AuthContextType;
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AuthContext.Provider value={ctx}>
        <Sidebar isOpen={false} onClose={vi.fn()} />
      </AuthContext.Provider>
    </MemoryRouter>,
  );
}

describe("Sidebar badge (real counts store)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCompanies.mockResolvedValue(0);
    resetJobCountsCache();
    resetPendingCompaniesCache();
  });

  it("shows the new numbers after reloadJobCounts()", async () => {
    mockCounts.mockResolvedValueOnce(jobs(0, 1, 2)).mockResolvedValueOnce(jobs(0, 1));
    renderSidebar();
    expect(await screen.findByRole("link", { name: "משרות, 3" })).toBeInTheDocument();
    await act(async () => reloadJobCounts());
    expect(await screen.findByRole("link", { name: "משרות, 2" })).toBeInTheDocument();
  });

  it("counts only new candidates: one waiting LONG_WAIT_DAYS or more is backlog", async () => {
    // 29 days is still new; 30 and 151 are not. The home lists those apart.
    mockCounts.mockResolvedValueOnce(jobs(LONG_WAIT_DAYS - 1, LONG_WAIT_DAYS, 151));
    renderSidebar();
    expect(await screen.findByRole("link", { name: "משרות, 1" })).toBeInTheDocument();
  });

  it("badges the companies item with the companies waiting for approval, and refreshes it", async () => {
    mockCounts.mockResolvedValue(jobs());
    mockCompanies.mockResolvedValueOnce(2).mockResolvedValueOnce(1);
    renderSidebar();
    const companies = await screen.findByRole("link", { name: "חברות, 2" });
    // The same badge as the jobs item: the count beside the label.
    expect(companies).toHaveTextContent("חברות2");
    // Approving one reloads the store.
    await act(async () => reloadPendingCompanies());
    expect(await screen.findByRole("link", { name: "חברות, 1" })).toBeInTheDocument();
  });

  it("hides the companies badge at 0, and when the store is reset (logout)", async () => {
    mockCounts.mockResolvedValue(jobs());
    mockCompanies.mockResolvedValueOnce(3).mockResolvedValueOnce(0);
    renderSidebar();
    await screen.findByRole("link", { name: "חברות, 3" });
    act(() => resetPendingCompaniesCache());
    expect(screen.getByRole("link", { name: "חברות" })).toBeInTheDocument();
    await act(async () => reloadPendingCompanies());
    expect(screen.getByRole("link", { name: "חברות" })).toBeInTheDocument();
    expect(mockCompanies).toHaveBeenCalledTimes(2);
  });

  it("keeps a dot on the companies icon in the job page's icon rail", async () => {
    mockCounts.mockResolvedValue(jobs());
    mockCompanies.mockResolvedValue(1);
    renderSidebar("/admin/jobs/1");
    const companies = await screen.findByRole("link", { name: "חברות, 1" });
    expect(companies.querySelector("span.rounded-full")).not.toBeNull();
  });
});
