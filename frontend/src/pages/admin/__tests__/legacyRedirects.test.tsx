import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

import "@/i18n";
import LegacyRedirect from "@/pages/admin/LegacyRedirect";
import { LEGACY_ADMIN_ROUTES } from "@/pages/admin/legacyRoutes";
import DashboardPage from "@/pages/DashboardPage";
import { UserRole } from "@/types/enums";

vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({ user: { role: UserRole.ADMIN, email: "admin@example.com" }, isAuthenticated: true }),
}));

/** Where the router ended up, with how it got there. */
function Landed() {
  const { pathname, search } = useLocation();
  return <output data-testid="landed">{pathname + search}</output>;
}

/** The app's legacy routes (the same list App.tsx maps), next to a stand-in for every page they lead to. */
function renderAt(url: string) {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        {LEGACY_ADMIN_ROUTES.map(({ path, to }) => (
          <Route key={path} path={path} element={<LegacyRedirect to={to} />} />
        ))}
        <Route path="/dashboard" element={<DashboardPage />} />
        <Route path="*" element={<Landed />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("removed admin routes redirect to their new home", () => {
  it.each([
    // the old jobs list
    ["/admin/jobs", "/admin"],
    ["/admin/jobs?status=PUBLISHED", "/admin"],
    ["/admin/jobs?status=PENDING_APPROVAL", "/admin?tab=closed"],
    ["/admin/jobs?status=CLOSED", "/admin?tab=closed"],
    // the old review queue
    ["/admin/review", "/admin"],
    ["/admin/review?tab=applications", "/admin"],
    ["/admin/review?tab=jobs", "/admin?tab=closed"],
    ["/admin/review?tab=companies", "/admin/companies?view=pending"],
    // the old applications list
    ["/admin/applications", "/admin"],
    ["/admin/applications?status=PENDING_ADMIN_REVIEW", "/admin"],
    ["/admin/applications?job=7", "/admin/jobs/7"],
    ["/admin/applications?job=7&status=HIRED", "/admin/jobs/7"],
    ["/admin/applications?job=abc", "/admin"],
    // the old admin dashboard
    ["/dashboard", "/admin"],
    // the old account page
    ["/admin/profile", "/admin/settings"],
  ])("%s -> %s", async (from, to) => {
    renderAt(from);
    expect(await screen.findByTestId("landed")).toHaveTextContent(to);
    expect(screen.getByTestId("landed").textContent).toBe(to);
  });

  it("leaves the new job page alone", async () => {
    renderAt("/admin/jobs/7?stage=PENDING_CONTACT&candidate=3");
    expect((await screen.findByTestId("landed")).textContent).toBe("/admin/jobs/7?stage=PENDING_CONTACT&candidate=3");
  });
});
