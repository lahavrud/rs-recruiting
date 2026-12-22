import { describe, expect, it } from "vitest";

import { calm, directional, FADE, pick, PUSH, ROLE_PRESETS, SPRING } from "@/design/motion";

import type { Transition } from "motion/react";

/** Damping ratio of a stiffness/damping spring (unit mass). */
function zeta(t: Transition): number {
  const { stiffness, damping } = t as { stiffness: number; damping: number };
  return damping / (2 * Math.sqrt(stiffness));
}

/** A spring is calm if it is (near-)critically damped or explicitly has no bounce. */
function nonOvershooting(t: Transition): boolean {
  const s = t as { type?: string; bounce?: number; stiffness?: number };
  if (s.type !== "spring") return true;
  if (s.bounce === 0) return true;
  return s.stiffness !== undefined && zeta(t) >= 0.9; // eslint-disable-line no-magic-numbers -- the threshold under test
}

describe("design/motion", () => {
  it("reduced motion gets the plain fade", () => {
    expect(pick(true, SPRING)).toBe(FADE);
    expect(pick(true, ROLE_PRESETS.swap)).toBe(FADE);
    expect(pick(false, SPRING)).toBe(SPRING);
    expect(pick(null, SPRING)).toBe(SPRING);
  });

  it("no spring overshoots", () => {
    for (const t of [SPRING, PUSH, calm(0.2), ...Object.values(ROLE_PRESETS)]) expect(nonOvershooting(t)).toBe(true);
    expect(zeta(SPRING)).toBeGreaterThanOrEqual(0.9); // eslint-disable-line no-magic-numbers
  });

  it.each(Object.entries(ROLE_PRESETS))("role preset %s settles within 0.3 s", (_name, t) => {
    const { visualDuration, duration } = t as { visualDuration?: number; duration?: number };
    expect(visualDuration ?? duration).toBeLessThanOrEqual(0.3); // eslint-disable-line no-magic-numbers
  });

  it("forward travels with the reading direction", () => {
    // RTL: forward moves from the left toward the right, so it starts to the left (negative x).
    expect(directional("rtl", 8)).toBe(-8);
    expect(directional("ltr", 8)).toBe(8);
  });
});
