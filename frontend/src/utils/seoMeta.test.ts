import { describe, expect, it } from "vitest";

import { jobDescription, jobTitleTag, normalizeCity, withBrand } from "./seoMeta";
import cases from "./seoMeta.cases.json";

// The same cases run against the backend (tests/api/test_seo_meta.py).
describe("job page title and description", () => {
  it.each(cases)("$name", ({ input, title, description }) => {
    expect(jobTitleTag(input.title, input.location)).toBe(title);
    expect(jobDescription(input)).toBe(description);
  });

  it("keeps titles near 60 characters", () => {
    for (const c of cases) expect(jobTitleTag(c.input.title, c.input.location).length).toBeLessThanOrEqual(60);
  });
});

describe("normalizeCity", () => {
  it("unifies hyphen and space spellings and trims", () => {
    expect(normalizeCity("בני-ברק ")).toBe("בני ברק");
    expect(normalizeCity(" בני  ברק")).toBe("בני ברק");
    expect(normalizeCity("תל אביב - יפו")).toBe("תל אביב - יפו");
    expect(normalizeCity(null)).toBe("");
  });
});

describe("withBrand", () => {
  it("appends the brand once", () => {
    expect(withBrand("שכר מנהל נכסים")).toBe("שכר מנהל נכסים | RS Recruiting");
    expect(withBrand("x | RS Recruiting")).toBe("x | RS Recruiting");
  });
});
