import { describe, expect, it } from "vitest";

import { readFileSync } from "node:fs";
import { resolve } from "node:path";


// jsdom has no Tailwind and computes no custom properties, so the token contract is pinned on the stylesheet text.
const css = readFileSync(resolve(__dirname, "../index.css"), "utf8");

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

  it("defines the disabled action as a neutral fill by default", () => {
    expect(ruleBodies("@theme static").join("\n")).toMatch(/--color-action-disabled: rgb\(255 255 255/);
  });
});
