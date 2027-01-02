import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

import "@/i18n";
import { getApplications } from "@/services/adminApplications";

import OtherApplications from "../components/OtherApplications";

vi.mock("@/services/adminApplications", () => ({ getApplications: vi.fn() }));

describe("OtherApplications", () => {
  it("links each other application by its job's title, isolated so a Latin one keeps its period at its end", async () => {
    vi.mocked(getApplications).mockResolvedValue({
      items: [
        { id: 11, job_id: 7, status: "PENDING_ADMIN_REVIEW", job: { id: 7, title: "Senior Facilities Manager." } },
        { id: 12, job_id: 8, status: "INTERVIEWING", job: { id: 8, title: "Maintenance Lead." } },
      ],
      next_cursor: null,
    } as never);
    render(
      <MemoryRouter>
        <OtherApplications candidateId={5} applicationId={11} />
      </MemoryRouter>,
    );
    const title = await screen.findByText("Maintenance Lead.");
    expect(title).toHaveAttribute("dir", "auto");
    const link = title.closest("a")!;
    expect(link).toHaveAttribute("href", "/admin/jobs/8?candidate=12");
    expect(link).not.toHaveAttribute("dir");
    expect(screen.queryByText("Senior Facilities Manager.")).toBeNull();
  });
});
