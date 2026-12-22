import { describe, expect, it } from "vitest";

import { isSafeRedirect } from "@/utils/validators";

describe("isSafeRedirect", () => {
  it.each(["/admin", "/admin/jobs/5?stage=new", "/candidate/profile"])(
    "accepts %s",
    (v) => {
      expect(isSafeRedirect(v)).toBe(true);
    },
  );

  it.each([
    "//evil.com",
    "/\\evil.com",
    "/\t/evil.com",
    "/\n/evil.com",
    "/\r/evil.com",
    "/\t\\evil.com",
    "https://evil.com",
    "evil.com",
    "",
    null,
    undefined,
  ])("refuses %s", (v) => {
    expect(isSafeRedirect(v)).toBe(false);
  });
});
