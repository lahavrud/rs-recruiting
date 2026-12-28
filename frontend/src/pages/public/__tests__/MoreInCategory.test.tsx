import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

import "@/i18n";
import MoreInCategory from "@/pages/public/components/MoreInCategory";

vi.mock("@/services/jobs", () => ({
  getJobCategory: vi.fn(async () => ({
    slug: "nihul-veachzakat-mivnim",
    name: "אחזקה ותפעול נכסים",
    h1: "דרושים באחזקת מבנים ותפעול נכסים",
    jobs: [1, 2, 3, 4, 5].map((id) => ({ id, title: `משרה ${id} ` })),
  })),
}));

describe("MoreInCategory", () => {
  it("links the hub and up to three other jobs, never the current one", async () => {
    render(
      <MemoryRouter>
        <MoreInCategory slug="nihul-veachzakat-mivnim" jobId={1} />
      </MemoryRouter>,
    );
    expect(
      await screen.findByRole("link", { name: "דרושים באחזקת מבנים ותפעול נכסים" }),
    ).toHaveAttribute("href", "/jobs/category/nihul-veachzakat-mivnim");
    expect(screen.queryByRole("link", { name: "משרה 1" })).toBeNull();
    expect(screen.getAllByRole("link", { name: /^משרה \d$/ })).toHaveLength(3);
  });
});
