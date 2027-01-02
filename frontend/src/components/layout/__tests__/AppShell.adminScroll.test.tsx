/**
 * In the signed-in shell, <main> is the page's scroll container, except on the
 * record workspaces that scroll inside their own panes. A plain page that the
 * shell treats as a workspace is cut off at the screen's height with no
 * scrollbar: the company page with a long jobs list was (2026-12-28).
 */
import { act, fireEvent, render } from "@testing-library/react";
import { Link, MemoryRouter } from "react-router-dom";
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
    ["a person's page", "/admin/candidates/5"],
    ["the settings page", "/admin/settings"],
  ])("%s scrolls in <main>", (_page, path) => {
    const classes = mainClasses(path);
    expect(classes).toContain("overflow-y-auto");
    expect(classes).not.toContain("overflow-hidden");
  });

  it.each([
    ["the job page", "/admin/jobs/43"],
  ])("%s scrolls in its own panes", (_page, path) => {
    const classes = mainClasses(path);
    expect(classes).toContain("overflow-hidden");
    expect(classes).not.toContain("overflow-y-auto");
  });
});

describe("where <main> starts when the page changes", () => {
  function shellAt(path: string) {
    const view = render(
      <MemoryRouter initialEntries={[path]}>
        <AppShell>
          <Link to="/admin/candidates/5">person</Link>
          <Link to="/admin/jobs/44">next job</Link>
        </AppShell>
      </MemoryRouter>,
    );
    const main = () => view.container.querySelector("main") as HTMLElement;
    return { view, main };
  }

  it("opens a person at the top even from a list scrolled far down (its own <main>)", async () => {
    const { view, main } = shellAt("/admin/candidates");
    const listMain = main();
    listMain.scrollTop = 3000;
    await act(async () => fireEvent.click(view.getByText("person")));
    expect(main()).not.toBe(listMain);
    expect(main().scrollTop).toBe(0);
  });

  it("keeps the job page's <main> between jobs, as its split pane expects", async () => {
    const { view, main } = shellAt("/admin/jobs/43");
    const jobMain = main();
    await act(async () => fireEvent.click(view.getByText("next job")));
    expect(main()).toBe(jobMain);
  });
});
