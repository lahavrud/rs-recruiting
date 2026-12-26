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

  it("asks for four digits before searching a phone", () => {
    expect(searchQuery("05")).toEqual({ q: null, hint: "phoneTooShort" });
    expect(searchQuery("+972")).toEqual({ q: null, hint: "phoneTooShort" });
    expect(searchQuery("052-1")).toEqual({ q: "052-1", hint: null });
  });

  it("drops the direction marks a number copied from WhatsApp carries", () => {
    expect(searchQuery("⁦+972 52-123-4567⁩")).toEqual({ q: "+972 52-123-4567", hint: null });
    expect(searchQuery("‎050‎")).toEqual({ q: null, hint: "phoneTooShort" });
  });

  it("does not hold back a short query that has letters", () => {
    expect(searchQuery("a1")).toEqual({ q: "a1", hint: null });
  });
});
