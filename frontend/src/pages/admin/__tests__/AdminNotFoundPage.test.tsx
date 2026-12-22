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
});
