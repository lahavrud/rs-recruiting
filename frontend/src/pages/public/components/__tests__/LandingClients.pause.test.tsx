/**
 * Accessibility audit P2 (WCAG 2.2.2, Level A): the client-logo strip moved for as long as the
 * page was open, and only hover or drag paused it. A visible button now stops and restarts it.
 *
 * motion's useReducedMotion reads matchMedia once per module instance, so the reduced case is
 * in LandingClients.reducedMotion.test.tsx (vitest isolates files).
 */
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeAll, describe, expect, it, vi } from "vitest";

import "@/i18n";
import LandingClients from "@/pages/public/components/LandingClients";

class Observer {
  observe() {}
  unobserve() {}
  disconnect() {}
}

beforeAll(() => {
  vi.stubGlobal("ResizeObserver", Observer);
  vi.stubGlobal("IntersectionObserver", Observer);
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }),
  });
});

describe("client-logo strip", () => {
  it("has a visible button that stops the motion and starts it again", () => {
    render(<LandingClients />);
    const pause = screen.getByRole("button", { name: "עצירת תנועת הלוגואים" });
    fireEvent.click(pause);
    const play = screen.getByRole("button", { name: "הפעלת תנועת הלוגואים" });
    // Stopped by the button the marks keep their colour: mono is for hover and drag.
    expect(document.querySelector(".marquee-paused")).toBeNull();
    fireEvent.click(play);
    expect(screen.getByRole("button", { name: "עצירת תנועת הלוגואים" })).toBeInTheDocument();
  });
});
