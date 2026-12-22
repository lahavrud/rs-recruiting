import { act, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import "@/i18n";
import Sidebar from "@/components/layout/Sidebar";
import { AuthContext, type AuthContextType } from "@/contexts/AuthContext";
import { reloadJobCounts, resetJobCountsCache } from "@/hooks/useJobCounts";
import { UserRole } from "@/types/enums";

const { mockCounts } = vi.hoisted(() => ({ mockCounts: vi.fn() }));
vi.mock("@/services/adminJobs", () => ({ getJobApplicationCounts: mockCounts }));

const jobs = (n: number) => [
  { job_id: 1, title: "a", job_status: "PUBLISHED", counts: { PENDING_ADMIN_REVIEW: n }, new_candidates: [] },
];

describe("Sidebar badge (real counts store)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetJobCountsCache();
  });

  it("shows the new numbers after reloadJobCounts()", async () => {
    mockCounts.mockResolvedValueOnce(jobs(3)).mockResolvedValueOnce(jobs(2));
    const ctx = {
      user: { id: 1, email: "a@b.c", role: UserRole.ADMIN, mfaEnabled: true },
      isAuthenticated: true,
      isInitializing: false,
      isLoggingOut: false,
      logout: vi.fn(),
    } as unknown as AuthContextType;
    render(
      <MemoryRouter initialEntries={["/admin"]}>
        <AuthContext.Provider value={ctx}>
          <Sidebar isOpen={false} onClose={vi.fn()} />
        </AuthContext.Provider>
      </MemoryRouter>,
    );
    expect(await screen.findByRole("link", { name: "משרות, 3" })).toBeInTheDocument();
    await act(async () => reloadJobCounts());
    expect(await screen.findByRole("link", { name: "משרות, 2" })).toBeInTheDocument();
  });
});
