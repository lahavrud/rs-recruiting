import { describe, expect, it } from "vitest";

import { legacyAnchor, tabFromParam } from "../settingsTabs";

describe("settings tabs", () => {
  it("reads a known tab from the query only", () => {
    expect(tabFromParam("security")).toBe("security");
    expect(tabFromParam("profile")).toBe("profile");
    expect(tabFromParam("nope")).toBeNull();
    expect(tabFromParam(null)).toBeNull();
  });

  it("maps every old section link to its tab and row", () => {
    expect(legacyAnchor("#password")).toEqual({ tab: "security", anchor: "password" });
    expect(legacyAnchor("#sessions")).toEqual({ tab: "security", anchor: "sessions" });
    expect(legacyAnchor("#recovery")).toEqual({ tab: "security", anchor: "recovery" });
    expect(legacyAnchor("#profile")).toEqual({ tab: "profile", anchor: "profile" });
    expect(legacyAnchor("#nope")).toBeNull();
    expect(legacyAnchor("")).toBeNull();
  });
});
