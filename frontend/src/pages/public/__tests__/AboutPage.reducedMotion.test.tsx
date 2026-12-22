/**
 * Site audit B13: prefers-reduced-motion was honoured only on the landing.
 * The About page's per-character rise, slides, fades and parallax, and the
 * .page-enter fade every route uses, ran regardless.
 *
 * motion's useReducedMotion reads matchMedia once per module instance, so this
 * file only covers the reduced case (vitest isolates files).
 */

import { render, screen } from "@testing-library/react";
import { HelmetProvider } from "react-helmet-async";
import { MemoryRouter } from "react-router-dom";
import { beforeAll, describe, expect, it } from "vitest";

import AboutPage from "@/pages/public/AboutPage";

import { readFileSync } from "node:fs";
import path from "node:path";

// Read from disk: vitest stubs CSS imports (even ?raw) to an empty string.
const css = readFileSync(path.resolve(__dirname, "../../../index.css"), "utf-8");

beforeAll(() => {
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

/** The body of every `@media <query> { ... }` block in `source`. */
function mediaBlocks(source: string, query: string): string[] {
  const blocks: string[] = [];
  let from = 0;
  for (;;) {
    const at = source.indexOf(`@media ${query}`, from);
    if (at === -1) return blocks;
    const open = source.indexOf("{", at);
    let depth = 1;
    let i = open + 1;
    for (; depth > 0; i++) {
      if (source[i] === "{") depth++;
      if (source[i] === "}") depth--;
    }
    blocks.push(source.slice(open + 1, i - 1));
    from = i;
  }
}

describe("reduced motion", () => {
  it("renders the About page settled: no animations, nothing hidden for a reveal", () => {
    const { container } = render(
      <HelmetProvider>
        <MemoryRouter>
          <AboutPage />
        </MemoryRouter>
      </HelmetProvider>,
    );
    expect(screen.getByRole("heading", { level: 1 })).toBeInTheDocument();

    const styled = [...container.querySelectorAll<HTMLElement>("[style]")];
    expect(styled.filter((el) => el.style.animation)).toEqual([]);
    // Left out: the background images (hidden until loaded) and the closed
    // FAQ answers (collapsed, not waiting for a reveal).
    const hidden = styled.filter(
      (el) => el.style.opacity === "0" && !el.style.backgroundImage && el.style.maxHeight !== "0px",
    );
    expect(hidden).toEqual([]);
    expect(styled.filter((el) => /translateY\(1|scaleX\(0/.test(el.style.transform))).toEqual([]);
    expect(container.querySelector(".animate-bounce")).toBeNull();
  });

  it("stops the scroll chevron's looping bounce", () => {
    const { container } = render(
      <HelmetProvider>
        <MemoryRouter>
          <AboutPage />
        </MemoryRouter>
      </HelmetProvider>,
    );
    // Tailwind animate-* classes loop in CSS, out of motion's reach. Every one
    // on the page must sit behind motion-safe:, which Tailwind compiles to
    // @media (prefers-reduced-motion: no-preference). Checked in Chromium
    // too: animation-name is "none" under reduce and "bounce" without it.
    const animated = [...container.querySelectorAll<HTMLElement>("[class*='animate-']")];
    const chevron = animated.find((el) => el.className.includes("animate-bounce"));
    expect(chevron).toBeDefined();
    const ungated = animated.flatMap((el) =>
      el.className.split(/\s+/).filter((c) => c.includes("animate-") && !c.startsWith("motion-safe:")),
    );
    expect(ungated).toEqual([]);
  });

  it("only fades routes in when there is no motion preference", () => {
    const gated = mediaBlocks(css, "(prefers-reduced-motion: no-preference)").join("\n");
    expect(gated).toMatch(/\.page-enter\s*\{[^}]*animation:\s*page-in/);

    let ungated = css;
    for (const block of mediaBlocks(css, "(prefers-reduced-motion: no-preference)")) {
      ungated = ungated.replace(block, "");
    }
    expect(ungated).not.toMatch(/\.page-enter\s*\{[^}]*animation/);
  });
});
