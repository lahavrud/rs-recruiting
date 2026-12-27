import { describe, expect, it } from "vitest";

import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";

// Placeholders are text under WCAG 1.4.3 (only disabled controls are exempt), and axe
// doesn't measure them, so nothing else catches a faint one. The `placeholder` token is
// 4.5:1 or better in every theme (design/tokens.css); a raw colour isn't checked anywhere.
const SRC = resolve(__dirname, "..");

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return e.name === "__tests__" ? [] : sourceFiles(p);
    return /\.(tsx?|css)$/.test(e.name) ? [p] : [];
  });
}

describe("placeholder colour", () => {
  it("paints every placeholder with the placeholder token", () => {
    const offenders = sourceFiles(SRC).flatMap((file) =>
      [...readFileSync(file, "utf8").matchAll(/placeholder:[\w!-]*text-[^\s"'`]+|placeholder-[\w/-]+|::placeholder/g)]
        .map((m) => m[0])
        .filter((cls) => cls !== "placeholder:text-placeholder")
        .map((cls) => `${relative(SRC, file)}: ${cls}`),
    );
    expect(offenders).toEqual([]);
  });
});
