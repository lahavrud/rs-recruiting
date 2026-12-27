import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";

import "@/i18n";
import StagePipeline from "@/components/admin/workspace/StagePipeline";

describe("StagePipeline", () => {
  it("links each stage that has candidates, its visible text inside its name and in the same order", () => {
    render(
      <MemoryRouter>
        <StagePipeline jobId={7} counts={{ PENDING_ADMIN_REVIEW: 3, INTERVIEWING: 12 }} variant="slim" />
      </MemoryRouter>,
    );
    const links = screen.getAllByRole("link");
    expect(links.map((a) => a.getAttribute("aria-label"))).toEqual(["חדשים: 3", "הועברו לחברה: 12"]);
    // A phone shows the caption: label, a space, then the number, as the name reads (WCAG 2.5.3).
    for (const link of links) {
      const name = link.getAttribute("aria-label")!.replace(":", "");
      expect(name).toContain(link.textContent!.replace(/\s+/g, " ").trim());
    }
  });
});
