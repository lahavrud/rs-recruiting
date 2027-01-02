import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

import "@/i18n";
import JobHubLinks from "@/pages/public/components/JobHubLinks";

const mocks = vi.hoisted(() => ({ hubs: [] as unknown[] }));
vi.mock("@/services/jobs", () => ({ getJobCategories: vi.fn(async () => mocks.hubs) }));

describe("JobHubLinks", () => {
  it("links only the hubs that have open jobs", async () => {
    mocks.hubs = [
      { slug: "a-hub", name: "חטיבה א", job_count: 2 },
      { slug: "b-hub", name: "חטיבה ב", job_count: 0 },
    ];
    render(
      <MemoryRouter>
        <JobHubLinks />
      </MemoryRouter>,
    );
    expect(await screen.findByRole("link", { name: "חטיבה א" })).toHaveAttribute(
      "href",
      "/jobs/category/a-hub",
    );
    expect(screen.queryByRole("link", { name: "חטיבה ב" })).toBeNull();
  });

  it("renders nothing when every hub is empty", async () => {
    mocks.hubs = [{ slug: "a-hub", name: "חטיבה א", job_count: 0 }];
    const { container } = render(
      <MemoryRouter>
        <JobHubLinks />
      </MemoryRouter>,
    );
    await new Promise((r) => setTimeout(r, 20));
    expect(container).toBeEmptyDOMElement();
  });
});
