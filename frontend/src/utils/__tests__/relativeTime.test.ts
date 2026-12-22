import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import i18n from "@/i18n";
import { formatDaysAgo } from "@/utils/relativeTime";

const t = i18n.t.bind(i18n);
const NOW = new Date("2026-12-22T12:00:00Z");

function daysAgo(days: number): string {
  return new Date(NOW.getTime() - days * 86_400_000).toISOString();
}

describe("formatDaysAgo", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });
  afterEach(() => vi.useRealTimers());

  it.each([
    [0, "היום"],
    [1, "אתמול"],
    [2, "לפני יומיים"],
    [3, "לפני 3 ימים"],
    [7, "לפני שבוע"],
    [14, "לפני שבועיים"],
    [21, "לפני 3 שבועות"],
    [30, "לפני חודש"],
    [60, "לפני חודשיים"],
    [90, "לפני 3 חודשים"],
    [365, "לפני שנה"],
    [730, "לפני שנתיים"],
    [1095, "לפני 3 שנים"],
  ])("%i days ago reads %s", (days, expected) => {
    expect(formatDaysAgo(daysAgo(days), t)).toBe(expected);
  });

  it("never writes a numeral before a singular or dual noun", () => {
    for (const days of [2, 7, 14, 30, 60, 365, 730]) {
      expect(formatDaysAgo(daysAgo(days), t)).not.toMatch(/\d/);
    }
  });

  it("treats a future date (clock skew) as today", () => {
    expect(formatDaysAgo(daysAgo(-3), t)).toBe("היום");
  });
});
