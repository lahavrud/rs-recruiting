import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import "@/i18n";
import AdminProfilePage from "@/pages/admin/AdminProfilePage";

vi.mock("@/components/ui/SessionsSection", () => ({
  default: ({ headingLevel }: { headingLevel?: number }) => <section data-level={headingLevel} />,
}));
vi.mock("@/pages/admin/components/MfaRecoveryCard", () => ({ default: () => null }));

describe("AdminProfilePage", () => {
  it("has one h1, titles the tab with it and takes focus on arrival", () => {
    const { container } = render(<AdminProfilePage />);
    const h1 = screen.getByRole("heading", { level: 1 });
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(document.title).toBe(`${h1.textContent} — RS Recruiting`);
    expect(h1).toHaveFocus();
    // Its sections sit under the h1.
    expect(container.querySelector("[data-level]")).toHaveAttribute("data-level", "2");
  });
});
