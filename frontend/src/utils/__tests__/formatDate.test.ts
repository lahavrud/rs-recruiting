import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { formatTimeAgo } from "@/utils/formatDate";

const NOW = new Date("2026-12-22T12:00:00Z");
const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const MONTH_MS = 30 * DAY_MS;
const at = (offsetMs: number) => new Date(NOW.getTime() + offsetMs).toISOString();

describe("formatTimeAgo", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });
  afterEach(() => vi.useRealTimers());

  it.each([
    ["two hours ago", -2 * HOUR_MS, "לפני שעתיים"],
    ["in two hours", 2 * HOUR_MS, "בעוד שעתיים"],
    ["two months ago", -2 * MONTH_MS, "לפני חודשיים"],
    ["in two months", 2 * MONTH_MS, "בעוד חודשיים"],
  ])("drops ICU's bracketed number after a Hebrew dual: %s", (_, offset, text) => {
    expect(formatTimeAgo(at(offset))).toBe(text);
  });

  it("says now under a minute, and minutes from 60 seconds", () => {
    expect(formatTimeAgo(at(-5_000))).toBe("עכשיו");
    expect(formatTimeAgo(at(-59_000))).toBe("עכשיו");
    expect(formatTimeAgo(at(-82_000))).toBe("לפני דקה");
    expect(formatTimeAgo(at(-7 * 60_000))).toBe("לפני 7 דקות");
  });

  it("reads days from a day on, not hours", () => {
    expect(formatTimeAgo(at(-23 * HOUR_MS))).toBe("לפני 23 שעות");
    expect(formatTimeAgo(at(-29 * HOUR_MS))).toBe("אתמול");
    expect(formatTimeAgo(at(-2 * DAY_MS))).toBe("שלשום");
  });

  it("leaves other counts as ICU writes them", () => {
    expect(formatTimeAgo(at(-5 * HOUR_MS))).toBe("לפני 5 שעות");
  });
});
