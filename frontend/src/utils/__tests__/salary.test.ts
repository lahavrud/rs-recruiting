import { describe, expect, it } from "vitest";

import i18n from "@/i18n";
import { formatSalary } from "@/utils/salary";

const t = i18n.t.bind(i18n);
const LRI = "⁦";
const PDI = "⁩";

describe("formatSalary", () => {
  it("isolates a full range as one left-to-right run, min first", () => {
    expect(formatSalary(t, 12000, 15000)).toBe(`${LRI}12,000–15,000${PDI} ₪`);
  });

  it("adds the per-month unit outside the isolate", () => {
    expect(formatSalary(t, 18000, 24000, { perMonth: true })).toBe(
      `${LRI}18,000–24,000${PDI} ₪/חודש`,
    );
  });

  it("formats a lower bound only", () => {
    expect(formatSalary(t, 12000, null, { perMonth: true })).toBe("מ-12,000 ₪/חודש");
  });

  it("formats an upper bound only", () => {
    expect(formatSalary(t, null, 15000)).toBe("עד 15,000 ₪");
  });

  it("returns null when neither bound is set", () => {
    expect(formatSalary(t, null, null)).toBeNull();
  });

  it("treats 0 as a real bound, not missing", () => {
    expect(formatSalary(t, 0, 15000)).toBe(`${LRI}0–15,000${PDI} ₪`);
    expect(formatSalary(t, 12000, 0)).toBe(`${LRI}12,000–0${PDI} ₪`);
  });
});
