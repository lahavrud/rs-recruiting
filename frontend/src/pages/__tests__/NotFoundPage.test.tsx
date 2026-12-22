/**
 * Site audit B14: the 404 told every visitor "go to the dashboard", which
 * sends a logged-out visitor on to the login page.
 */
import { fireEvent, render, screen } from "@testing-library/react";
import { HelmetProvider } from "react-helmet-async";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import i18n from "@/i18n";
import NotFoundPage from "@/pages/NotFoundPage";

const { auth } = vi.hoisted(() => ({ auth: { isAuthenticated: false } }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => auth }));

const t = (key: string) => i18n.t(key);

function Where() {
  return <p data-testid="where">{useLocation().pathname}</p>;
}

function renderAt404() {
  render(
    <HelmetProvider>
      <MemoryRouter initialEntries={["/zzz"]}>
        <Routes>
          <Route path="*" element={<><NotFoundPage /><Where /></>} />
        </Routes>
      </MemoryRouter>
    </HelmetProvider>,
  );
}

describe("NotFoundPage", () => {
  beforeEach(() => {
    auth.isAuthenticated = false;
  });

  it("offers the home page and the jobs to a logged-out visitor", () => {
    renderAt404();
    expect(screen.queryByRole("button", { name: t("ui:notFound.goToDashboard") })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: t("ui:notFound.goToJobs") }));
    expect(screen.getByTestId("where")).toHaveTextContent("/jobs");
    fireEvent.click(screen.getByRole("button", { name: t("ui:notFound.goHome") }));
    expect(screen.getByTestId("where").textContent).toBe("/");
  });

  it("offers the dashboard to a logged-in user", () => {
    auth.isAuthenticated = true;
    renderAt404();
    expect(screen.queryByRole("button", { name: t("ui:notFound.goHome") })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: t("ui:notFound.goToDashboard") }));
    expect(screen.getByTestId("where")).toHaveTextContent("/dashboard");
  });
});
