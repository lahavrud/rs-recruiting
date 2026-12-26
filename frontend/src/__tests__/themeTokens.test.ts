import { describe, expect, it } from "vitest";

import { readFileSync } from "node:fs";
import { resolve } from "node:path";


// jsdom has no Tailwind and computes no custom properties, so the token contract is pinned on the stylesheet text.
const css = ["../index.css", "../design/tokens.css", "../design/theme-admin.css", "../design/theme-paper.css"]
  .map((f) => readFileSync(resolve(__dirname, f), "utf8"))
  .join("\n");

/** The body of every rule whose selector is exactly `selector`. */
function ruleBodies(selector: string): string[] {
  const out: string[] = [];
  let from = 0;
  for (;;) {
    const start = css.indexOf(`${selector} {`, from);
    if (start < 0) return out;
    const end = css.indexOf("}", start);
    out.push(css.slice(start, end));
    from = end;
  }
}

describe("theme tokens", () => {
  it("no admin theme block repaints the disabled action tokens (a disabled primary must look disabled)", () => {
    const blocks = ruleBodies('[data-theme="admin"]');
    expect(blocks.length).toBeGreaterThan(0);
    for (const block of blocks) expect(block).not.toMatch(/action-disabled/);
  });

  it("does not flatten the cursor of every disabled button in a theme", () => {
    expect(css).not.toMatch(/\[data-theme="admin"\][^{]*button:disabled/);
  });

  it("index.css takes its tokens from design/ and defines none of its own", () => {
    const index = readFileSync(resolve(__dirname, "../index.css"), "utf8");
    for (const f of ["tokens", "theme-admin", "theme-paper"]) expect(index).toContain(`@import "./design/${f}.css";`);
    expect(index).not.toMatch(/@theme/);
  });

  it("keeps the semantic tokens in `@theme static`, so a theme scope can remap any of them", () => {
    const statics = ruleBodies("@theme static").join("\n");
    for (const name of ["fg", "fg-muted", "surface", "surface-raised", "line", "skeleton", "focus", "destructive", "action"]) {
      expect(statics).toContain(`--color-${name}:`);
    }
  });

  it("keeps the stage hues admin-only: the utilities point at variables only the admin theme sets", () => {
    expect(ruleBodies("@theme").join("\n")).toMatch(/--color-stage-new: var\(--stage-new\);/);
    expect(ruleBodies('[data-theme="admin"]').join("\n")).toMatch(/--stage-new: #/);
    expect(css.replace(/\[data-theme="admin"\] \{[^}]*\}/g, "")).not.toMatch(/--stage-new: #/);
  });

  it("pins the press give and its timing (design/interactive.ts)", () => {
    const statics = ruleBodies("@theme static").join("\n");
    expect(statics).toMatch(/--press-scale: 0\.98;/);
    expect(statics).toMatch(/--press-sink: 1px;/);
    expect(statics).toMatch(/--duration-press: 100ms;/);
    expect(statics).toMatch(/--duration-hover: 120ms;/);
  });

  it("defines the disabled action as a neutral fill by default", () => {
    expect(ruleBodies("@theme static").join("\n")).toMatch(/--color-action-disabled: rgb\(255 255 255/);
  });
});
