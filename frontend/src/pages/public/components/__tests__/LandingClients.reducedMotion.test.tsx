/** Accessibility audit P2: under reduced motion the strip never moves, so it offers no pause. */
import { render, screen } from "@testing-library/react";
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
      matches: query.includes("prefers-reduced-motion"),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }),
  });
});

describe("client-logo strip under reduced motion", () => {
  it("stands still, so it has no pause button", () => {
    render(<LandingClients />);
    expect(screen.getAllByRole("img").length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: "עצירת תנועת הלוגואים" })).toBeNull();
    expect(document.querySelector(".marquee-paused")).not.toBeNull();
  });
});
