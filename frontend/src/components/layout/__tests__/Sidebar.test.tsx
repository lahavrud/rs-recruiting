import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import "@/i18n";
import Header from "@/components/layout/Header";
import Sidebar from "@/components/layout/Sidebar";
import { AuthContext, type AuthContextType } from "@/contexts/AuthContext";
import { UserRole } from "@/types/enums";

vi.mock("@/hooks/useJobCounts", () => ({
  // Two open jobs (new: 3 + 2) and a closed one whose new candidates must not count.
  useJobCounts: () => ({
    data: [
      { job_id: 1, title: "a", job_status: "PUBLISHED", counts: { PENDING_ADMIN_REVIEW: 3 } },
      { job_id: 2, title: "b", job_status: "PUBLISHED", counts: { PENDING_ADMIN_REVIEW: 2 } },
      { job_id: 3, title: "c", job_status: "closed", counts: { PENDING_ADMIN_REVIEW: 9 } },
    ],
    loading: false,
    error: null,
    reload: () => undefined,
  }),
}));

function renderWith(role: string, path: string, ui = <Sidebar isOpen={false} onClose={vi.fn()} />) {
  const ctx = {
    user: { id: 1, email: "a@b.c", role, mfaEnabled: true },
    isAuthenticated: true,
    isInitializing: false,
    isLoggingOut: false,
    logout: vi.fn(),
  } as unknown as AuthContextType;
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AuthContext.Provider value={ctx}>{ui}</AuthContext.Provider>
    </MemoryRouter>,
  );
}

describe("Sidebar", () => {
  beforeEach(() => vi.clearAllMocks());

  it("shows exactly four admin items and one badge, on the home item", () => {
    renderWith(UserRole.ADMIN, "/admin");
    const links = screen.getAllByRole("link");
    expect(links.map((l) => l.getAttribute("href"))).toEqual([
      "/admin",
      "/admin/companies",
      "/admin/candidates",
      "/admin/profile",
    ]);
    expect(screen.getByRole("link", { name: "משרות, 5" })).toHaveAttribute("aria-current", "page");
    expect(screen.queryByText("מעסיקים")).not.toBeInTheDocument();
    expect(screen.queryByText("גיוס")).not.toBeInTheDocument();
    expect(screen.queryByText("מועמדויות")).not.toBeInTheDocument();
  });

  it("collapses to an icon rail on the job page only", () => {
    const { container, unmount } = renderWith(UserRole.ADMIN, "/admin/jobs/12");
    expect(container.querySelector("aside")).toHaveClass("md:w-14");
    // Items keep accessible names and tooltips while the label is hidden.
    expect(screen.getByRole("link", { name: /חברות/ })).toHaveAttribute("title", "חברות");
    unmount();
    const home = renderWith(UserRole.ADMIN, "/admin");
    expect(home.container.querySelector("aside")).not.toHaveClass("md:w-14");
  });

  it("leaves the company sidebar as it was", () => {
    renderWith(UserRole.COMPANY, "/company/jobs");
    expect(screen.getByRole("link", { name: "המשרות שלי" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "חברות" })).not.toBeInTheDocument();
  });
});

describe("Header", () => {
  it("has no search for admins", () => {
    renderWith(UserRole.ADMIN, "/admin", <Header onMenuToggle={vi.fn()} />);
    expect(screen.queryByRole("searchbox")).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/חיפוש/)).not.toBeInTheDocument();
  });
});
