import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";

import "@/i18n";
import type { JobPublicRead } from "@/types/jobs";

import JobCardGrid from "../JobCardGrid";

const job: JobPublicRead = {
  id: 7,
  title: "מנהל מבנה",
  short_description: "ניהול מגדל משרדים",
  description: "",
  location: "תל אביב",
  is_featured: false,
  requirements: [],
  tags: [],
  salary_min: 18000,
  salary_max: 24000,
  created_at: "2026-12-01T10:00:00Z",
};

function renderGrid(jobs: JobPublicRead[]) {
  return render(
    <MemoryRouter>
      <JobCardGrid
        isLoading={false}
        filtered={jobs}
        hasActiveFilter={false}
        searchParamsString=""
        onClearFilters={() => {}}
        sentinelRef={() => {}}
      />
    </MemoryRouter>,
  );
}

describe("JobCardGrid salary", () => {
  it("renders the range inside an LTR isolate, min before max, currency after", () => {
    renderGrid([job]);
    const text = screen.getByText(/18,000/).textContent ?? "";

    // The isolate (LRI…PDI) is what keeps the RTL page from reversing the run.
    expect(text).toBe("⁦18,000–24,000⁩ ₪");
    const lri = text.indexOf("⁦");
    const pdi = text.indexOf("⁩");
    expect(lri).toBeLessThan(text.indexOf("18,000"));
    expect(text.indexOf("18,000")).toBeLessThan(text.indexOf("24,000"));
    expect(text.indexOf("24,000")).toBeLessThan(pdi);
    expect(pdi).toBeLessThan(text.indexOf("₪"));
  });

  it("falls back to the not-specified label without a salary", () => {
    renderGrid([{ ...job, salary_min: null as unknown as number, salary_max: null as unknown as number }]);
    expect(screen.getByText("לא צוין")).toBeInTheDocument();
  });
});
