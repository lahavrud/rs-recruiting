import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import "@/i18n";
import CandidateSearch from "@/components/admin/workspace/CandidateSearch";
import { getApplications } from "@/services/adminApplications";

vi.mock("@/services/adminApplications", () => ({ getApplications: vi.fn() }));

const app = (id: number, name: string, status: string, jobId: number) => ({
  id,
  status,
  job_id: jobId,
  candidate: { full_name: name, email: `${id}@x.com`, phone: "0501234567" },
  job: { title: "מנהל מתקנים", company_name: "פתרונות" },
});

describe("CandidateSearch", () => {
  beforeEach(() => vi.mocked(getApplications).mockReset());

  it("searches by name and links each result to the candidate on its job", async () => {
    vi.mocked(getApplications).mockResolvedValue({
      items: [
        app(5, "רוני שפירא", "PENDING_CONTACT", 3),
        app(6, "דנה לוי", "HIRED", 4), // matched via job title only: dropped
      ],
      next_cursor: null,
    } as never);
    render(
      <MemoryRouter>
        <CandidateSearch />
      </MemoryRouter>,
    );
    fireEvent.focusIn(screen.getByRole("searchbox"));
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "רוני" } });
    const link = await screen.findByRole("link", { name: /רוני שפירא/ });
    expect(link).toHaveAttribute("href", "/admin/jobs/3?stage=PENDING_CONTACT&candidate=5");
    expect(link).toHaveTextContent("לשיחה");
    expect(screen.queryByText("דנה לוי")).not.toBeInTheDocument();
  });

  it("says what to do when nothing matches", async () => {
    vi.mocked(getApplications).mockResolvedValue({ items: [], next_cursor: null } as never);
    render(
      <MemoryRouter>
        <CandidateSearch />
      </MemoryRouter>,
    );
    fireEvent.focusIn(screen.getByRole("searchbox"));
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "זזזז" } });
    expect(await screen.findByText(/לא נמצא מועמד/)).toBeInTheDocument();
  });
});
