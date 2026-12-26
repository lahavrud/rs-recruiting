import { describe, expect, it } from "vitest";

import { isPhoneQueryTooShort, isPhoneShaped, phoneDigitTerms, queryDir } from "@/utils/phoneSearch";

import { readFileSync } from "node:fs";
import { resolve } from "node:path";



interface PhoneCase {
  q: string;
  phone_shaped: boolean;
  terms: string[];
}

// One case table with the backend (tests/services/admin/test__filters.py), so
// the hint can't drift from what the search matches.
const { cases } = JSON.parse(
  readFileSync(resolve(__dirname, "../../../../tests/fixtures/phone_search_cases.json"), "utf8"),
) as { cases: PhoneCase[] };

describe.each(cases)("phone rule: $q", ({ q, phone_shaped, terms }) => {
  it("searches the same digits as the backend", () => {
    expect(phoneDigitTerms(q)).toEqual(terms);
  });

  it("is phone-shaped exactly when the table says", () => {
    expect(isPhoneShaped(q)).toBe(phone_shaped);
  });

  it("is too short exactly when phone-shaped with nothing to search", () => {
    expect(isPhoneQueryTooShort(q)).toBe(phone_shaped && terms.length === 0);
  });
});

describe("isPhoneShaped / queryDir", () => {
  it("reads a phone left to right and anything else by its content", () => {
    expect(isPhoneShaped("+972 50 123 4567")).toBe(true);
    expect(queryDir("+972 50 123 4567")).toBe("ltr");
    expect(queryDir("\u200E+972 50 123 4567\u200E")).toBe("ltr");
    expect(queryDir("דנה")).toBe("auto");
    expect(queryDir("dana@test.com")).toBe("auto");
  });
});
