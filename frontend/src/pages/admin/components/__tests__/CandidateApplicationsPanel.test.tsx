import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

import "@/i18n";
import CandidateApplicationsPanel from "@/pages/admin/components/CandidateApplicationsPanel";
import type { ApplicationWithDetails } from "@/types/candidates";

const { mockGetApplications } = vi.hoisted(() => ({ mockGetApplications: vi.fn() }));
vi.mock("@/services/adminApplications", () => ({ getApplications: mockGetApplications }));
vi.mock("@/services/adminCompanies", () => ({
  getActiveCompanies: () => Promise.resolve({ items: [] }),
}));

const APP = {
  id: 57,
  job_id: 2,
  candidate_id: 29,
  status: "PENDING_CONTACT",
  created_at: "2026-12-01T10:00:00Z",
  job: { id: 2, title: "טכנאי מיזוג אוויר", company_id: 3 },
} as unknown as ApplicationWithDetails;

describe("CandidateApplicationsPanel", () => {
  it("links each application to its candidate on the job page, not the old record", async () => {
    mockGetApplications.mockResolvedValue({ items: [APP] });
    render(
      <MemoryRouter>
        <CandidateApplicationsPanel candidateId={29} />
      </MemoryRouter>,
    );
    const link = await screen.findByRole("link", { name: /טכנאי מיזוג אוויר/ });
    expect(link).toHaveAttribute("href", "/admin/jobs/2?stage=PENDING_CONTACT&candidate=57");
  });

  it("labels every status, including the ones the panel once left blank", async () => {
    mockGetApplications.mockResolvedValue({
      items: [APP, { ...APP, id: 58, status: "IN_ADMIN_REVIEW" }],
    });
    render(
      <MemoryRouter>
        <CandidateApplicationsPanel candidateId={29} />
      </MemoryRouter>,
    );
    expect(await screen.findByText("לשיחה")).toBeInTheDocument();
    expect(screen.getByText("בבדיקה")).toBeInTheDocument();
  });
});
