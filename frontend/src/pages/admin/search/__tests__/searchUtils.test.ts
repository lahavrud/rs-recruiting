import { describe, expect, it } from "vitest";

import { searchQuery } from "../searchUtils";

describe("searchQuery", () => {
  it("sends nothing for an empty or whitespace query, with no hint", () => {
    expect(searchQuery("")).toEqual({ q: null, hint: null });
    expect(searchQuery("   ")).toEqual({ q: null, hint: null });
  });

  it("asks for a second character", () => {
    expect(searchQuery("נ")).toEqual({ q: null, hint: "tooShort" });
  });

  it("sends a name as typed, trimmed", () => {
    expect(searchQuery("  נועה כ ")).toEqual({ q: "נועה כ", hint: null });
  });

  // Which numbers are too short is the shared rule's (utils/phoneSearch.ts, tested against
  // tests/fixtures/phone_search_cases.json); here only that the search uses it.
  it("holds back a phone too short to match, counting +972 as a leading 0", () => {
    expect(searchQuery("+972 5")).toEqual({ q: null, hint: "phoneTooShort" });
    expect(searchQuery("052-1")).toEqual({ q: "052-1", hint: null });
  });

  it("sends a copied number without the direction marks around it", () => {
    expect(searchQuery("⁦+972 52-123-4567⁩")).toEqual({ q: "+972 52-123-4567", hint: null });
  });

  it("does not hold back a short query that has letters", () => {
    expect(searchQuery("a1")).toEqual({ q: "a1", hint: null });
  });
});
