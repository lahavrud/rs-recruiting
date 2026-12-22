/**
 * Site audit B10: no skip link on the public or candidate shells, and the
 * auth submit buttons removed the focus outline with nothing in its place.
 */
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

import AppShell from "@/components/layout/AppShell";
import i18n from "@/i18n";
import ForgotPasswordPage from "@/pages/ForgotPasswordPage";
import LoginPage from "@/pages/LoginPage";
import RegisterCandidatePage from "@/pages/RegisterCandidatePage";

const { auth } = vi.hoisted(() => ({
  auth: { current: { isAuthenticated: false, user: null as null | { role: string; email: string } } },
}));
vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({
    ...auth.current,
    isInitializing: false,
    isLoggingOut: false,
    login: vi.fn(),
    logout: vi.fn(),
  }),
}));

const skipLabel = () => i18n.t("nav:skipToContent");

function renderShell(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AppShell>
        <p>page body</p>
      </AppShell>
    </MemoryRouter>,
  );
}

describe("skip link", () => {
  it.each([
    ["public", "/jobs", false],
    ["candidate", "/candidate/applications", true],
  ])("is the first tab stop of the %s shell and moves focus to main", (_shell, path, signedIn) => {
    auth.current = signedIn
      ? { isAuthenticated: true, user: { role: "candidate", email: "dana@example.com" } }
      : { isAuthenticated: false, user: null };
    renderShell(path);

    const link = screen.getByRole("link", { name: skipLabel() });
    const focusables = document.querySelectorAll("a[href], button:not([disabled])");
    expect(focusables[0]).toBe(link);

    fireEvent.click(link);
    const main = screen.getByRole("main");
    expect(main).toHaveAttribute("id", "main-content");
    expect(document.activeElement).toBe(main);
  });
});

describe("auth submit buttons keep a visible keyboard focus ring", () => {
  it.each([
    ["login", LoginPage],
    ["forgot password", ForgotPasswordPage],
    ["candidate registration", RegisterCandidatePage],
  ])("%s", (_name, Page) => {
    auth.current = { isAuthenticated: false, user: null };
    const { container } = render(
      <MemoryRouter>
        <Page />
      </MemoryRouter>,
    );
    const submit = container.querySelector<HTMLButtonElement>("button[type=submit]")!;
    expect(submit.className).not.toMatch(/(^|\s)focus:outline-none/);
    expect(submit.className).toMatch(/focus-visible:outline-2/);
  });
});
