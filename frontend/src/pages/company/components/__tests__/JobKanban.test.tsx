import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import "@/i18n";
import JobKanban from "@/pages/company/components/JobKanban";
import type { CompanyApplicationRead } from "@/types/companies";

const { mockGetApplications } = vi.hoisted(() => ({ mockGetApplications: vi.fn() }));
vi.mock("@/services/companyJobs", () => ({
  getJobApplications: mockGetApplications,
  updateApplicationStatus: vi.fn(),
}));

function app(id: number): CompanyApplicationRead {
  return {
    id,
    job_id: 1,
    candidate_id: id,
    status: "APPROVED_BY_ADMIN",
    created_at: "2026-12-01T10:00:00Z",
    updated_at: "2026-12-01T10:00:00Z",
    ai_review: null,
    candidate: {
      id,
      full_name: `מועמד ${id}`,
      email: `c${id}@example.com`,
      phone: null,
    },
  };
}

describe("JobKanban heading", () => {
  beforeEach(() => {
    localStorage.clear();
    mockGetApplications.mockReset();
  });

  it("is a plain section heading with the count beside it, not a tab", async () => {
    mockGetApplications.mockResolvedValue([app(1), app(2)]);
    render(<JobKanban jobId={1} />);

    await screen.findByText("מועמד 1");
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent(
      /^מועמדים · 2$/,
    );
    expect(screen.queryByRole("tab")).not.toBeInTheDocument();
    // The count lives in the heading only: no separate "2 מועמדים" line.
    expect(screen.queryByText(/2 מועמדים/)).not.toBeInTheDocument();
  });

  it("leaves the count out on an empty board, which says so itself", async () => {
    mockGetApplications.mockResolvedValue([]);
    render(<JobKanban jobId={1} />);

    await screen.findByText("אין הגשות למשרה זו.");
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent(/^מועמדים$/);
  });
});

describe("JobKanban scroll region", () => {
  beforeEach(() => {
    mockGetApplications.mockReset();
  });

  it("can be scrolled from the keyboard: a focusable region named by the heading", async () => {
    mockGetApplications.mockResolvedValue([app(1)]);
    render(<JobKanban jobId={1} />);

    await screen.findByText("מועמד 1");
    const board = screen.getByRole("region", { name: /^מועמדים/ });
    expect(board).toHaveAttribute("tabindex", "0");
  });
});
