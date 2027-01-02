import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";

import "@/i18n";
import ApplicationLink from "@/components/admin/patterns/ApplicationLink";
import type { CandidateSearchApplication } from "@/types/candidates";

describe("ApplicationLink", () => {
  it("isolates the job's title on its truncating span, so a long Latin title is cut at its end", () => {
    const app = { id: 3, job_id: 7, job_title: "Senior Facilities Manager for the Northern Region Office Campus.", status: "INTERVIEWING" } as CandidateSearchApplication;
    render(
      <MemoryRouter>
        <ApplicationLink app={app} />
      </MemoryRouter>,
    );
    const title = screen.getByText(app.job_title);
    expect(title).toHaveAttribute("dir", "auto");
    expect(title).toHaveClass("truncate");
    expect(title.closest("a")).not.toHaveAttribute("dir");
  });
});
