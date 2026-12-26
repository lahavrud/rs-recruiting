/**
 * The theme sits on <html> (design/useThemeScope), so portals inherit it. It must be on for
 * every signed-in /admin route and off everywhere else, including after leaving the admin.
 */
import { act, render } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import AppShell from "@/components/layout/AppShell";

vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({
    isAuthenticated: true,
    user: { role: "ADMIN", email: "admin@example.com" },
    isInitializing: false,
    isLoggingOut: false,
    login: vi.fn(),
    logout: vi.fn(),
  }),
}));
vi.mock("@/hooks/useJobCounts", () => ({ useJobCounts: () => ({ data: undefined }) }));

function shell(path: string) {
  const router = createMemoryRouter([{ path: "*", element: <AppShell><p>page</p></AppShell> }], {
    initialEntries: [path],
  });
  const view = render(<RouterProvider router={router} />);
  return { router, ...view };
}

const theme = () => document.documentElement.dataset.theme;

afterEach(() => {
  delete document.documentElement.dataset.theme;
});

describe("theme scope on <html>", () => {
  it("is admin on an admin route", () => {
    shell("/admin/jobs/7");
    expect(theme()).toBe("admin");
  });

  it("comes off when the admin navigates to a site page", async () => {
    const { router } = shell("/admin");
    expect(theme()).toBe("admin");
    await act(() => router.navigate("/jobs"));
    expect(theme()).toBeUndefined();
  });

  it("comes off on unmount", () => {
    const { unmount } = shell("/admin");
    unmount();
    expect(theme()).toBeUndefined();
  });

  it("is never set on a site page", () => {
    shell("/candidate/applications");
    expect(theme()).toBeUndefined();
  });
});
