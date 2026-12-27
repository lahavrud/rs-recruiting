import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

import i18n from "@/i18n";
import RegisterCandidatePage from "@/pages/RegisterCandidatePage";

vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({ isAuthenticated: false, isInitializing: false, user: null }),
}));
vi.mock("@/services/auth", () => ({ registerCandidate: vi.fn() }));

describe("RegisterCandidatePage agreements", () => {
  it("labels the two agreement cards without section letters", () => {
    render(
      <MemoryRouter>
        <RegisterCandidatePage />
      </MemoryRouter>,
    );
    const terms = i18n.t("auth:register.agreementSectionSiteTerms");
    const privacy = i18n.t("auth:register.agreementSectionPrivacy");
    // The candidate form shows two of the company form's three sections, so
    // lettered labels started at "ב." with no "א.".
    for (const title of [terms, privacy]) {
      expect(title).not.toMatch(/^[א-ת]\.\s/);
      expect(screen.getAllByText(title).length).toBeGreaterThan(0);
    }
  });
});

describe("RegisterCandidatePage from the already-applied screen", () => {
  it("starts with the address on the application, so activation links it", () => {
    render(
      <MemoryRouter initialEntries={["/register-candidate?email=Dana%40example.com"]}>
        <RegisterCandidatePage />
      </MemoryRouter>,
    );
    expect(document.querySelector<HTMLInputElement>("input[name=email]")?.value).toBe("Dana@example.com");
  });
});
