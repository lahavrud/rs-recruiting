import { afterEach, describe, expect, it, vi } from "vitest";

import { cvKindOf, isAndroid, isTouchDevice, usesPhoneReader } from "../cvReaderUtils";

afterEach(() => vi.unstubAllGlobals());

function media(matching: string | null) {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: matching != null && query.includes(matching) }));
}
function userAgent(ua: string) {
  vi.stubGlobal("navigator", { userAgent: ua, platform: "Linux armv8l", maxTouchPoints: 5 });
}

describe("usesPhoneReader", () => {
  it("opens the phone reader below the wide breakpoint, and on a touch device at any width", () => {
    expect(usesPhoneReader(false, false)).toBe(true);
    expect(usesPhoneReader(true, true)).toBe(true);
    expect(usesPhoneReader(false, true)).toBe(true);
  });

  it("keeps the browser's own viewer on a wide screen that is not a touch device", () => {
    expect(usesPhoneReader(true, false)).toBe(false);
  });
});

describe("isTouchDevice", () => {
  it("is true for a touch-first pointer (pointer: coarse) at any width", () => {
    media("pointer: coarse");
    expect(isTouchDevice()).toBe(true);
    expect(usesPhoneReader(true)).toBe(true);
  });

  it("is true where no pointer can hover", () => {
    media("any-hover: none");
    expect(isTouchDevice()).toBe(true);
  });

  it("is true on Android even when the media query says a fine pointer (a tablet with a mouse)", () => {
    media(null);
    userAgent("Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36");
    expect(isAndroid()).toBe(true);
    expect(isTouchDevice()).toBe(true);
  });

  it("is false on a desktop with a mouse", () => {
    media(null);
    userAgent("Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36");
    expect(isTouchDevice()).toBe(false);
    expect(usesPhoneReader(true)).toBe(false);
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
