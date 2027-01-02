import { describe, expect, it } from "vitest";

import { CANDIDATE_QUERY_MAX, isNarrowed, readCandidatesQuery, splitAtHit, withCandidatesQuery } from "../candidatesUtils";

const read = (qs: string) => readCandidatesQuery(new URLSearchParams(qs));

describe("candidate query in the URL", () => {
  it("reads every param and falls back to the default for junk", () => {
    expect(read("")).toEqual({
      q: "",
      stage: null,
      job: null,
      hasCv: false,
      noApplications: false,
      deleted: false,
      sort: "activity",
    });
    expect(read("q=אחזקה&stage=OFFER&job=7&cv=1&noapp=1&deleted=1&sort=name")).toEqual({
      q: "אחזקה",
      stage: "OFFER",
      job: 7,
      hasCv: true,
      noApplications: true,
      deleted: true,
      sort: "name",
    });
    expect(read("stage=NOPE&job=abc&sort=email&cv=0")).toMatchObject({ stage: null, job: null, sort: "activity", hasCv: false });
  });

  it("writes only what differs from the default, and keeps other params", () => {
    const out = withCandidatesQuery(new URLSearchParams("tab=x&sort=name"), { sort: "activity", hasCv: true, q: " מנהל " });
    expect(out.toString()).toBe("tab=x&q=%D7%9E%D7%A0%D7%94%D7%9C&cv=1");
  });

  it("makes 'no applications' and a stage or job exclude each other", () => {
    const withStage = new URLSearchParams("stage=OFFER&job=3");
    expect(withCandidatesQuery(withStage, { noApplications: true }).toString()).toBe("noapp=1");
    expect(withCandidatesQuery(new URLSearchParams("noapp=1"), { stage: "OFFER" }).toString()).toBe("stage=OFFER");
    expect(withCandidatesQuery(new URLSearchParams("noapp=1"), { job: 4 }).toString()).toBe("job=4");
  });

  it("cuts a search to the API's 100 characters, reading and writing", () => {
    expect(read(`q=${"ב".repeat(CANDIDATE_QUERY_MAX * 2)}`).q).toHaveLength(100);
    expect(withCandidatesQuery(new URLSearchParams(), { q: "ג".repeat(CANDIDATE_QUERY_MAX * 2) }).get("q")).toHaveLength(100);
  });

  it("counts the 100 in characters, as the API does, and never splits an emoji", () => {
    const cases = [
      // 61 characters but 121 UTF-16 units: a unit cut at 100 split the 50th emoji in half.
      ["a" + "😀".repeat(60), "a" + "😀".repeat(60)],
      // Over 100 characters: cut at the 100th, a whole emoji.
      ["a" + "😀".repeat(120), "a" + "😀".repeat(CANDIDATE_QUERY_MAX - 1)],
    ];
    for (const [long, expected] of cases) {
      const fromUrl = read(`q=${encodeURIComponent(long)}`).q;
      const written = withCandidatesQuery(new URLSearchParams(), { q: long }).get("q") ?? "";
      for (const q of [fromUrl, written]) {
        expect(q).toBe(expected);
        expect(() => encodeURIComponent(q)).not.toThrow();
      }
    }
  });

  it("knows when the list is narrowed (the sort does not narrow)", () => {
    expect(isNarrowed(read("sort=name"))).toBe(false);
    expect(isNarrowed(read("q=%20"))).toBe(false);
    expect(isNarrowed(read("deleted=1"))).toBe(true);
  });
});

describe("splitAtHit", () => {
  it("splits a snippet around the first hit, ignoring case", () => {
    expect(splitAtHit("…ניסיון כמנהל אחזקה במבנים…", "מנהל אחזקה")).toEqual(["…ניסיון כ", "מנהל אחזקה", " במבנים…"]);
    expect(splitAtHit("Senior Maintenance Lead", "maintenance")).toEqual(["Senior ", "Maintenance", " Lead"]);
  });

  it("looks for what the API searched: no direction marks, whitespace collapsed", () => {
    expect(splitAtHit("…ניסיון כמנהל אחזקה במבנים…", "\u200Fמנהל   אחזקה\u200E ")).toEqual(["…ניסיון כ", "מנהל אחזקה", " במבנים…"]);
  });

  it("keeps the hit on the right letters when lower-casing changes the length", () => {
    // "İ" lower-cases to two code units ("i̇"), which would shift a naive index by one.
    expect(splitAtHit("İstanbul office lead", "office")).toEqual(["İstanbul ", "office", " lead"]);
    expect(splitAtHit("Senior İT Lead", "İT")).toEqual(["Senior ", "İT", " Lead"]);
  });

  it("returns the whole text before when there is no hit", () => {
    expect(splitAtHit("טקסט", "zzz")).toEqual(["טקסט", "", ""]);
    expect(splitAtHit("טקסט", "  ")).toEqual(["טקסט", "", ""]);
  });
});
