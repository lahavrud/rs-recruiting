/**
 * Site audit B12: candidate and public pages without an <h1> (their visible
 * title was PageHeader's eyebrow paragraph, or an <h2> on the auth state
 * cards), and the About hero <h1> whose per-character spans joined the words.
 */
import { render, screen } from "@testing-library/react";
import { HelmetProvider } from "react-helmet-async";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

import PageHeader from "@/components/ui/PageHeader";
import i18n from "@/i18n";
import CandidateApplicationsPage from "@/pages/candidate/CandidateApplicationsPage";
import AboutPage from "@/pages/public/AboutPage";
import RegisterPage from "@/pages/RegisterPage";
import ResetPasswordPage from "@/pages/ResetPasswordPage";

vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ isAuthenticated: false, user: null }) }));
vi.mock("@/services/candidate", () => ({
  listMyApplications: vi.fn(async () => ({ items: [], next_cursor: null })),
}));
vi.mock("@/services/auth", () => ({
  getInviteMetadata: vi.fn(),
  register: vi.fn(),
  resetPassword: vi.fn(),
  validateResetToken: vi.fn(),
}));

const t = (key: string) => i18n.t(key);

function renderAt(ui: React.ReactNode) {
  return render(
    <HelmetProvider>
      <MemoryRouter>{ui}</MemoryRouter>
    </HelmetProvider>,
  );
}

describe("PageHeader", () => {
  it("renders the eyebrow as the page h1 when it is the page title", () => {
    renderAt(<PageHeader eyebrow="ההגשות שלי" isPageTitle />);
    expect(screen.getByRole("heading", { level: 1, name: "ההגשות שלי" })).toBeInTheDocument();
  });

  it("keeps the eyebrow a paragraph by default (admin pages have their own h1)", () => {
    renderAt(<PageHeader eyebrow="משרות" />);
    expect(screen.queryByRole("heading")).toBeNull();
    expect(screen.getByText("משרות").tagName).toBe("P");
  });
});

describe("page h1", () => {
  it("/candidate/applications has one", async () => {
    renderAt(<CandidateApplicationsPage />);
    expect(
      await screen.findByRole("heading", { level: 1, name: t("candidate:applications.eyebrow") }),
    ).toBeInTheDocument();
  });

  it("/register without an invite has one", () => {
    renderAt(<RegisterPage />);
    expect(
      screen.getByRole("heading", { level: 1, name: t("auth:register.noToken.title") }),
    ).toBeInTheDocument();
  });

  it("/reset-password without a token has one", async () => {
    renderAt(<ResetPasswordPage />);
    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: t("auth:resetPassword.invalidToken.title"),
      }),
    ).toBeInTheDocument();
  });
});

describe("About hero h1", () => {
  it("is named with its real words, spaces included", () => {
    renderAt(<AboutPage />);
    const expected = `${t("about:hero.headlineLine1")} ${t("about:hero.headlineLine2")}`;
    const h1 = screen.getByRole("heading", { level: 1, name: expected });
    expect(h1.textContent?.replace(/\s+/g, " ").trim()).toBe(expected);
  });
});
