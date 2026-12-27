import { describe, expect, it } from "vitest";

import { nextTabIndex } from "../tabsUtils";

describe("nextTabIndex", () => {
  it("follows what is seen: in RTL left goes forward and right back, both wrap", () => {
    expect(nextTabIndex("ArrowLeft", 0, 3, true)).toBe(1);
    expect(nextTabIndex("ArrowRight", 0, 3, true)).toBe(2);
    expect(nextTabIndex("ArrowLeft", 2, 3, true)).toBe(0);
  });

  it("goes the other way in LTR", () => {
    expect(nextTabIndex("ArrowRight", 0, 3, false)).toBe(1);
    expect(nextTabIndex("ArrowLeft", 0, 3, false)).toBe(2);
  });

  it("jumps with Home and End and ignores other keys", () => {
    expect(nextTabIndex("Home", 2, 3, true)).toBe(0);
    expect(nextTabIndex("End", 0, 3, true)).toBe(2);
    expect(nextTabIndex("Tab", 0, 3, true)).toBeNull();
    expect(nextTabIndex("ArrowDown", 0, 3, true)).toBeNull();
  });
});
