import { describe, expect, it } from "vitest";

import { isPhoneQueryTooShort, isPhoneShaped, queryDir } from "@/utils/phoneSearch";

// The cases mirror tests/services/admin/test__filters.py::test_phone_digit_terms.
describe("isPhoneQueryTooShort", () => {
  it.each(["050", "05", " 050 ", "+972 5", "+972 50", "00972-50", "(05)", "-"])(
    "%s is too short to match a phone",
    (q) => {
      expect(isPhoneQueryTooShort(q)).toBe(true);
    },
  );

  it.each([
    "0501",
    "050-1234567",
    "+972 50 123 4567",
    "972501112233",
    // A bare 972 short of a full number is plain digits, not "0".
    "972-1",
    "97250",
  ])("%s is long enough", (q) => {
    expect(isPhoneQueryTooShort(q)).toBe(false);
  });

  it.each(["", "  ", "dan", "dan2024", "05a", "٠٥٠"])(
    "%j is not a phone search",
    (q) => {
      expect(isPhoneQueryTooShort(q)).toBe(false);
    },
  );
});

describe("isPhoneShaped / queryDir", () => {
  it("reads a phone left to right and anything else by its content", () => {
    expect(isPhoneShaped("+972 50 123 4567")).toBe(true);
    expect(queryDir("+972 50 123 4567")).toBe("ltr");
    expect(queryDir("דנה")).toBe("auto");
    expect(queryDir("dana@test.com")).toBe("auto");
  });
});
