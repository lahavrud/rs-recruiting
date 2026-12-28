/**
 * In the signed-in shell, <main> is the page's scroll container, except on the
 * record workspaces that scroll inside their own panes. A plain page that the
 * shell treats as a workspace is cut off at the screen's height with no
 * scrollbar: the company page with a long jobs list was (2026-12-28).
 */
import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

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

function mainClasses(path: string) {
  const { container } = render(
    <MemoryRouter initialEntries={[path]}>
      <AppShell>
        <p>page body</p>
      </AppShell>
    </MemoryRouter>,
  );
  const main = container.querySelector("main");
  expect(main).not.toBeNull();
  return (main as HTMLElement).className.split(/\s+/);
}

describe("which admin pages scroll in <main>", () => {
  it.each([
    ["the company page", "/admin/companies/3"],
    ["the companies list", "/admin/companies"],
    ["the candidates list", "/admin/candidates"],
    ["the settings page", "/admin/settings"],
  ])("%s scrolls in <main>", (_page, path) => {
    const classes = mainClasses(path);
    expect(classes).toContain("overflow-y-auto");
    expect(classes).not.toContain("overflow-hidden");
  });

  it.each([
    ["the job page", "/admin/jobs/43"],
    ["a candidate record", "/admin/candidates/5"],
  ])("%s scrolls in its own panes", (_page, path) => {
    const classes = mainClasses(path);
    expect(classes).toContain("overflow-hidden");
    expect(classes).not.toContain("overflow-y-auto");
  });
});
