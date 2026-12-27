import { describe, expect, it } from "vitest";

import { passwordErrors, profileErrors, profileUpdate } from "../settingsFormUtils";
import { currentSection, sectionFromHash } from "../settingsSections";

const PROFILE = { email: "a@b.co", full_name: "דנה לוי", phone: "0501234567" };

describe("profileUpdate", () => {
  it("sends only what changed, and blank as null", () => {
    expect(profileUpdate(PROFILE, " דנה לוי ", "0501234567")).toEqual({});
    expect(profileUpdate(PROFILE, "דנה", "0501234567")).toEqual({ full_name: "דנה" });
    expect(profileUpdate(PROFILE, "דנה לוי", "  ")).toEqual({ phone: null });
  });
});

describe("profileErrors", () => {
  it("accepts a formatted Israeli mobile and an empty phone", () => {
    expect(profileErrors("דנה", "050-123 4567")).toEqual({});
    expect(profileErrors("", "")).toEqual({});
  });

  it("names the fields the server would refuse", () => {
    expect(profileErrors("ד", "03-1234567")).toEqual({
      name: "admin:settings.profile.errors.nameShort",
      phone: "admin:settings.profile.errors.phone",
    });
  });
});

describe("passwordErrors", () => {
  const ok = { current: "x", next: "Fresh-Pass1", confirm: "Fresh-Pass1", code: "123456" };

  it("passes a complete form", () => {
    expect(passwordErrors(ok)).toEqual({});
  });

  it("checks the rule, the confirmation and the code", () => {
    expect(passwordErrors({ ...ok, next: "short", confirm: "short" }).next).toBe(
      "publicJobs:application.validation.passwordMin",
    );
    expect(passwordErrors({ ...ok, confirm: "Other-Pass1" }).confirm).toBe(
      "admin:settings.password.errors.mismatch",
    );
    expect(passwordErrors({ ...ok, code: "123" }).code).toBe("admin:settings.password.errors.codeLength");
    expect(passwordErrors({ ...ok, current: "" }).current).toBe("admin:settings.password.errors.currentRequired");
  });
});

describe("sections", () => {
  it("reads a known section from the hash only", () => {
    expect(sectionFromHash("#password")).toBe("password");
    expect(sectionFromHash("#nope")).toBeNull();
    expect(sectionFromHash("")).toBeNull();
  });

  it("is the last section past the line, or the last one at the end", () => {
    expect(currentSection([0, 500, 900, 1300], 140, false)).toBe(0);
    expect(currentSection([-600, 100, 500, 900], 140, false)).toBe(1);
    expect(currentSection([-900, -400, 60, 300], 140, true)).toBe(3);
  });
});
