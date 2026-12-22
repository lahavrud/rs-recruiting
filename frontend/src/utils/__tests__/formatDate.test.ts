import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { formatTimeAgo } from "@/utils/formatDate";

const NOW = new Date("2026-12-22T12:00:00Z");
const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const ago = (ms: number) => new Date(NOW.getTime() - ms).toISOString();

describe("formatTimeAgo", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });
  afterEach(() => vi.useRealTimers());

  it("drops ICU's bracketed number after a Hebrew dual", () => {
    expect(formatTimeAgo(ago(2 * HOUR_MS))).toBe("לפני שעתיים");
    expect(formatTimeAgo(ago(60 * DAY_MS))).not.toMatch(/\(\d+\)/);
  });

  it("leaves other counts as ICU writes them", () => {
    expect(formatTimeAgo(ago(5 * HOUR_MS))).toBe("לפני 5 שעות");
  });
});
