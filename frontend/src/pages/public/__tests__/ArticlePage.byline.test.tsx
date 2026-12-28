import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

import "@/i18n";
import ArticlePage from "@/pages/public/ArticlePage";

vi.mock("@/components/ui/SeoHead", () => ({ default: () => null }));
vi.mock("@/services/jobs", () => ({
  getPublicJobs: vi.fn(async () => ({ items: [], next_cursor: null })),
}));

describe("article byline", () => {
  it("names the author and his title without a gendered verb, and shows no empty bio", () => {
    render(
      <MemoryRouter initialEntries={["/articles/sachar-nihul-nechasim-2026"]}>
        <Routes>
          <Route path="/articles/:slug" element={<ArticlePage />} />
        </Routes>
      </MemoryRouter>,
    );
    const byline = screen.getByTestId("article-byline");
    expect(byline).toHaveTextContent("מאת: רוני ר., מייסד RS Recruiting");
    expect(byline.querySelectorAll("p")).toHaveLength(1);
    expect(byline.querySelector("a")).toBeNull();
  });
});
