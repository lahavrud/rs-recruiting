import { render, screen, waitFor, within } from "@testing-library/react";
import { HelmetProvider } from "react-helmet-async";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";

import { PublicFooter } from "@/components/layout/PublicShell";
import { SUPPORT_EMAIL } from "@/constants/contact";
import i18n from "@/i18n";
import {
  FIX_MAX_DAYS,
  formatStatementDate,
  STATEMENT_SECTIONS,
  STATEMENT_UPDATED,
} from "@/pages/public/accessibilityStatement";
import AccessibilityStatementPage from "@/pages/public/AccessibilityStatementPage";

const t = (key: string, options?: Record<string, unknown>) => i18n.t(key, options);
const list = (key: string) => i18n.t(key, { returnObjects: true }) as string[];

function renderPage() {
  render(
    <HelmetProvider>
      <MemoryRouter>
        <AccessibilityStatementPage />
      </MemoryRouter>
    </HelmetProvider>,
  );
}

describe("AccessibilityStatementPage", () => {
  it("has one h1, its own tab title, and an h2 per section", async () => {
    renderPage();
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(t("legal:accessibility.title"));
    for (const { id } of STATEMENT_SECTIONS) {
      expect(
        screen.getByRole("heading", { level: 2, name: t(`legal:accessibility.${id}.title`) }),
      ).toBeInTheDocument();
    }
    await waitFor(() => expect(document.title).toContain(t("legal:accessibility.title")));
  });

  it("shows the day as written, in any timezone", () => {
    expect(formatStatementDate("2026-12-27")).toContain("27");
  });

  it("shows the update date from the data file", () => {
    renderPage();
    expect(
      screen.getByText(t("legal:accessibility.updated", { date: formatStatementDate(STATEMENT_UPDATED) })),
    ).toBeInTheDocument();
  });

  it("lists every adjustment and every known limitation from the locale file", () => {
    renderPage();
    for (const id of ["adjustments", "limitations"]) {
      const section = screen.getByRole("region", { name: t(`legal:accessibility.${id}.title`) });
      const items = within(section).getAllByRole("listitem");
      expect(items.map((li) => li.textContent)).toEqual(list(`legal:accessibility.${id}.items`));
    }
  });

  it("says how to report a problem: the support address, the reply time and the fix deadline", () => {
    renderPage();
    const link = screen.getByRole("link", { name: SUPPORT_EMAIL });
    expect(link.getAttribute("href")).toMatch(new RegExp(`^mailto:${SUPPORT_EMAIL}\\?subject=`));
    expect(
      screen.getByText(t("legal:accessibility.contact.response", { days: FIX_MAX_DAYS })),
    ).toBeInTheDocument();
  });

  it("names no coordinator and claims no exemption: neither applies to this service", () => {
    renderPage();
    const text = document.body.textContent ?? "";
    expect(text).not.toMatch(/רכז|רכזת|פטור/);
  });
});

describe("PublicFooter", () => {
  it("links to the accessibility statement", () => {
    render(
      <MemoryRouter>
        <PublicFooter />
      </MemoryRouter>,
    );
    expect(screen.getByRole("link", { name: t("nav:accessibility") })).toHaveAttribute(
      "href",
      "/accessibility",
    );
  });
});
