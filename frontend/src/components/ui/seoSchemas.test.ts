import { describe, expect, it } from "vitest";

import author from "@/content/articles/author.json";

import { ORGANIZATION_ID, authorPerson, siteGraph } from "./seoSchemas";
import expected from "./seoSchemas.expected.json";

describe("organization entity", () => {
  const org = siteGraph()[0] as Record<string, unknown>;

  it("is one EmploymentAgency with LinkedIn, a PNG logo and areaServed", () => {
    expect(org["@id"]).toBe(ORGANIZATION_ID);
    expect(org["@type"]).toEqual(["Organization", "EmploymentAgency"]);
    expect(org.sameAs).toEqual(["https://www.linkedin.com/company/rs-recruiting"]);
    expect((org.logo as { url: string }).url).toMatch(/\.png$/);
    const area = org.areaServed as { name: string }[];
    expect(area[0].name).toBe("ישראל");
    expect(area.map((a) => a.name)).toContain("בני ברק");
  });

  it("publishes no address and no phone", () => {
    expect(org.address).toBeUndefined();
    expect(org.telephone).toBeUndefined();
    expect(JSON.stringify(org)).not.toMatch(/streetAddress|telephone/);
  });
});

describe("authorPerson", () => {
  it("is a Person working for the organization; empty bio, link and photo are left out", () => {
    const person = authorPerson() as Record<string, unknown>;
    expect(author.name).toBe("רוני ר.");
    expect(person).toEqual({
      "@type": "Person",
      name: "רוני ר.",
      jobTitle: "מייסד RS Recruiting",
      knowsAbout: ["ניהול נכסים", "אחזקת מבנים", "גיוס והשמה"],
      url: "https://rs-recruiting.com/about",
      worksFor: { "@id": ORGANIZATION_ID },
    });
  });
});

// The same file is asserted by tests/api/test_seo_meta.py against _jsonld.py, so the SPA
// and the prerender cannot drift on any field (logo, contactType, knowsAbout, email...).
describe("shared expected graph", () => {
  it("matches the backend builders", () => {
    expect(JSON.parse(JSON.stringify(siteGraph()))).toEqual(expected.siteGraph);
    expect(JSON.parse(JSON.stringify(authorPerson()))).toEqual(expected.authorPerson);
  });
});
