import { describe, expect, it } from "vitest";

import { cvKindOf, usesPhoneReader } from "../cvReaderUtils";

describe("usesPhoneReader", () => {
  it("opens the phone reader below the wide breakpoint, and on iOS at any width", () => {
    expect(usesPhoneReader(false, false)).toBe(true);
    expect(usesPhoneReader(true, true)).toBe(true);
    expect(usesPhoneReader(false, true)).toBe(true);
  });

  it("keeps the browser's own viewer on a wide screen that is not iOS", () => {
    expect(usesPhoneReader(true, false)).toBe(false);
  });
});

describe("cvKindOf", () => {
  it.each([
    ["resumes/4f1c.pdf", "pdf"],
    ["resumes/4f1c.PDF", "pdf"],
    ["resumes/4f1c.docx", "docx"],
    ["resumes/4f1c.doc", "other"],
    ["resumes/4f1c", "other"],
    ["a.b/resumes/noext", "other"],
  ] as const)("%s is %s", (path, kind) => {
    expect(cvKindOf(path)).toBe(kind);
  });
});
