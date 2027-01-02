import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useNavigate } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import "@/i18n";
import { PublicHeader } from "@/components/layout/PublicShell";
import { AuthContext, type AuthContextType } from "@/contexts/AuthContext";

const anonymous = {
  user: null,
  isAuthenticated: false,
  isInitializing: false,
  isLoggingOut: false,
  logout: () => {},
} as unknown as AuthContextType;

// #941's rename turned the CSS keywords "solid" and "transparent" inside these
// inline styles into "isSolid"/"isTransparent". The browser dropped the invalid
// declarations, so the public header lost its border (and its solid background
// on scroll) without any error. jsdom drops invalid values the same way.
// Stands in for browser Back: a route change the menu didn't make (jsdom ignores inert).
function ToJobs() {
  const navigate = useNavigate();
  return (
    <button type="button" onClick={() => void navigate("/jobs")}>
      to-jobs
    </button>
  );
}

function renderHeader(isTransparent?: boolean) {
  const { container } = render(
    <MemoryRouter>
      <ToJobs />
      <AuthContext.Provider value={anonymous}>
        <PublicHeader isTransparent={isTransparent} />
      </AuthContext.Provider>
    </MemoryRouter>,
  );
  return container.querySelector("header") as HTMLElement;
}

describe("PublicHeader inline styles", () => {
  it("keeps a valid hairline when solid", () => {
    expect(renderHeader().style.borderBottom).toBe("1px solid rgba(255, 255, 255, 0.06)");
  });

  it("keeps a valid hairline when transparent and not scrolled", () => {
    expect(renderHeader(true).style.borderBottom).toBe("1px solid rgba(255, 255, 255, 0.08)");
  });
});

// Audit P5: the phone menu left focus on its button, let Tab walk the page behind, ignored
// Escape, and its links were Tab stops while closed.
describe("PublicHeader phone menu", () => {
  // A phone: below sm, where the menu exists (jsdom's own window is 1024px wide).
  beforeEach(() =>
    vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} })),
  );
  afterEach(() => vi.unstubAllGlobals());

  const menuButton = () => screen.getByRole("button", { name: "תפריט" });
  const overlay = () => document.getElementById(menuButton().getAttribute("aria-controls") ?? "");

  it("is inert while closed", () => {
    renderHeader();
    expect(menuButton()).toHaveAttribute("aria-expanded", "false");
    expect(overlay()).toHaveAttribute("inert");
  });

  it("opens modal, with focus on its first link and the page behind inert", () => {
    renderHeader();
    menuButton().focus();
    fireEvent.click(menuButton());
    expect(overlay()).not.toHaveAttribute("inert");
    const firstLink = overlay()?.querySelector("nav a");
    expect(document.activeElement).toBe(firstLink);
    // The page behind, the header and its menu button included, is inert; the menu has its own close.
    expect(menuButton().closest("[inert]")).not.toBeNull();
    expect(overlay()?.querySelector('button[aria-label="סגירת תפריט ניווט"]')).not.toBeNull();
  });

  it("closes on Escape and gives focus back to the button", () => {
    renderHeader();
    menuButton().focus();
    fireEvent.click(menuButton());
    fireEvent.keyDown(document.activeElement as Element, { key: "Escape" });
    expect(overlay()).toHaveAttribute("inert");
    expect(document.activeElement).toBe(menuButton());
  });

  it("closes from its own close button and gives focus back", () => {
    renderHeader();
    menuButton().focus();
    fireEvent.click(menuButton());
    const close = overlay()?.querySelector<HTMLButtonElement>('button[aria-label="סגירת תפריט ניווט"]');
    fireEvent.click(close as HTMLButtonElement);
    expect(overlay()).toHaveAttribute("inert");
    expect(document.activeElement).toBe(menuButton());
  });

  // Code review #1303: browser Back left the menu open over the page it went back to.
  it("closes when the route changes under it", () => {
    renderHeader();
    menuButton().focus();
    fireEvent.click(menuButton());
    expect(menuButton()).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(screen.getByRole("button", { name: "to-jobs" }));
    expect(menuButton()).toHaveAttribute("aria-expanded", "false");
    expect(overlay()).toHaveAttribute("inert");
  });
});
