import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";

import "@/i18n";
import AdminNotFoundPage from "@/pages/admin/AdminNotFoundPage";

describe("AdminNotFoundPage", () => {
  it("says the page is not there and leads back to the jobs home", () => {
    render(
      <MemoryRouter initialEntries={["/admin/no-such-page"]}>
        <AdminNotFoundPage />
      </MemoryRouter>,
    );
    expect(screen.getByRole("heading", { name: "הדף לא נמצא" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "חזרה למשרות" })).toHaveAttribute("href", "/admin");
  });

  it("is the page's one h1, titled, and takes focus on arrival", () => {
    render(
      <MemoryRouter initialEntries={["/admin/no-such-page"]}>
        <AdminNotFoundPage />
      </MemoryRouter>,
    );
    const h1 = screen.getByRole("heading", { level: 1, name: "הדף לא נמצא" });
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(h1).toHaveAttribute("data-page-heading");
    expect(h1).toHaveFocus();
    expect(document.title).toBe("הדף לא נמצא — RS Recruiting");
  });
});
