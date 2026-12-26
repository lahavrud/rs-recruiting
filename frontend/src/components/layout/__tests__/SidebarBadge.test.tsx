import { act, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import "@/i18n";
import { LONG_WAIT_DAYS } from "@/components/admin/workspace/jobCounts";
import Sidebar from "@/components/layout/Sidebar";
import { AuthContext, type AuthContextType } from "@/contexts/AuthContext";
import { reloadJobCounts, resetJobCountsCache } from "@/hooks/useJobCounts";
import { UserRole } from "@/types/enums";

const { mockCounts } = vi.hoisted(() => ({ mockCounts: vi.fn() }));
vi.mock("@/services/adminJobs", () => ({ getJobApplicationCounts: mockCounts }));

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

function renderSidebar() {
  const ctx = {
    user: { id: 1, email: "a@b.c", role: UserRole.ADMIN, mfaEnabled: true },
    isAuthenticated: true,
    isInitializing: false,
    isLoggingOut: false,
    logout: vi.fn(),
  } as unknown as AuthContextType;
  return render(
    <MemoryRouter initialEntries={["/admin"]}>
      <AuthContext.Provider value={ctx}>
        <Sidebar isOpen={false} onClose={vi.fn()} />
      </AuthContext.Provider>
    </MemoryRouter>,
  );
}

describe("Sidebar badge (real counts store)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetJobCountsCache();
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
});
