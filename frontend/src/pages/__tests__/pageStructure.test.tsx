/**
 * Accessibility audit X3, F6, P6, C1, P9: pages with the site's generic tab title, the
 * already-applied screen with no h1, the job page's section titles as paragraphs, company pages
 * with no headings, and the privacy policy 403px wide at 320.
 */
import { render, screen, waitFor } from "@testing-library/react";
import { HelmetProvider } from "react-helmet-async";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

import LegalProse from "@/components/ui/LegalProse";
import SettingsCard from "@/components/ui/SettingsCard";
import i18n from "@/i18n";
import CandidateApplicationsPage from "@/pages/candidate/CandidateApplicationsPage";
import CompanyJobsPage from "@/pages/company/CompanyJobsPage";
import CompanyPostJobPage from "@/pages/company/CompanyPostJobPage";
import ForgotPasswordPage from "@/pages/ForgotPasswordPage";
import LoginPage from "@/pages/LoginPage";
import AlreadyApplied from "@/pages/public/components/AlreadyApplied";
import RegisterCandidatePage from "@/pages/RegisterCandidatePage";
import RegisterPage from "@/pages/RegisterPage";
import ResetPasswordPage from "@/pages/ResetPasswordPage";

vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({
    isAuthenticated: false,
    isInitializing: false,
    user: null,
    login: vi.fn(),
  }),
}));
vi.mock("@/services/candidate", () => ({
  listMyApplications: vi.fn(async () => ({ items: [], next_cursor: null })),
}));
vi.mock("@/services/auth", () => ({
  getInviteMetadata: vi.fn(),
  register: vi.fn(),
  registerCandidate: vi.fn(),
  requestPasswordReset: vi.fn(),
  resendCandidateActivation: vi.fn(),
  resetPassword: vi.fn(),
  validateResetToken: vi.fn(async () => {
    throw new Error("invalid");
  }),
}));
vi.mock("@/services/companyJobs", () => ({
  createJob: vi.fn(),
  deleteJob: vi.fn(),
  getCompanyJobs: vi.fn(async () => ({ items: [], next_cursor: null })),
}));
vi.mock("@/services/companyProfile", () => ({
  getMyCompanyStats: vi.fn(async () => null),
}));

// The job form's auto-growing fields measure themselves; jsdom has no ResizeObserver.
vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
);

const t = (key: string) => i18n.t(key);
const tab = (title: string) => `${title} — RS Recruiting`;

function renderAt(ui: React.ReactNode) {
  return render(
    <HelmetProvider>
      <MemoryRouter>{ui}</MemoryRouter>
    </HelmetProvider>,
  );
}

describe("tab title follows the page's h1", () => {
  it.each([
    ["/login", () => <LoginPage />, "auth:login.subtitle"],
    [
      "/register-candidate",
      () => <RegisterCandidatePage />,
      "auth:registerCandidate.subtitle",
    ],
    ["/forgot-password", () => <ForgotPasswordPage />, "auth:forgotPassword.title"],
    [
      "/register without an invite",
      () => <RegisterPage />,
      "auth:register.noToken.title",
    ],
    [
      "/candidate/applications",
      () => <CandidateApplicationsPage />,
      "candidate:applications.eyebrow",
    ],
    ["/company/jobs", () => <CompanyJobsPage />, "company:jobs.title"],
    ["/company/jobs/new", () => <CompanyPostJobPage />, "company:jobs.createTitle"],
  ])("%s", async (_path, ui, key) => {
    renderAt(ui());
    expect(
      await screen.findByRole("heading", { level: 1, name: t(key) }),
    ).toBeInTheDocument();
    // usePageTitle sets the title in an effect, after the render that shows the h1.
    await waitFor(() => expect(document.title).toBe(tab(t(key))));
  });

  it("/reset-password with a dead link names the dead link", async () => {
    renderAt(<ResetPasswordPage />);
    await screen.findByRole("heading", {
      level: 1,
      name: t("auth:resetPassword.invalidToken.title"),
    });
    await waitFor(() =>
      expect(document.title).toBe(tab(t("auth:resetPassword.invalidToken.title"))),
    );
  });

  it("the already-applied screen has an h1 and its own title", async () => {
    renderAt(<AlreadyApplied jobId={3} applicationId={7} isEditable={false} />);
    expect(
      screen.getByRole("heading", {
        level: 1,
        name: t("publicJobs:alreadyApplied.title"),
      }),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(document.title).toBe(`${t("publicJobs:alreadyApplied.title")} | RS Recruiting`),
    );
  });
});

describe("company page headings", () => {
  it("/company/jobs: the stats and the list are h2 sections under the h1", async () => {
    renderAt(<CompanyJobsPage />);
    await screen.findByRole("heading", { level: 1 });
    expect(
      screen.getByRole("heading", { level: 2, name: t("company:jobs.statsHeading") }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { level: 2, name: t("company:jobs.listHeading") }),
    ).toBeInTheDocument();
  });

  it("/company/jobs/new: each form section is an h2", async () => {
    renderAt(<CompanyPostJobPage />);
    await screen.findByRole("heading", { level: 1 });
    for (const section of ["basics", "description", "requirements", "compensation"]) {
      expect(
        screen.getByRole("heading", {
          level: 2,
          name: t(`company:jobs.form.sections.${section}`),
        }),
      ).toBeInTheDocument();
    }
  });
});

describe("SettingsCard", () => {
  it("is an h3 under a section, an h2 where it sits right under the h1", () => {
    const { rerender } = render(
      <SettingsCard icon={null} title="מכשירים">
        x
      </SettingsCard>,
    );
    expect(
      screen.getByRole("heading", { level: 3, name: "מכשירים" }),
    ).toBeInTheDocument();
    rerender(
      <SettingsCard icon={null} title="מכשירים" headingLevel={2}>
        x
      </SettingsCard>,
    );
    expect(
      screen.getByRole("heading", { level: 2, name: "מכשירים" }),
    ).toBeInTheDocument();
  });
});

describe("LegalProse", () => {
  it("lets a long unbroken URL wrap, so the policy fits 320px", () => {
    const { container } = render(<LegalProse bodyKey="legal:privacy.body" />);
    const sections = container.querySelectorAll("section");
    expect(sections.length).toBeGreaterThan(0);
    for (const section of sections) {
      expect(section).toHaveClass("wrap-anywhere");
    }
  });
});
