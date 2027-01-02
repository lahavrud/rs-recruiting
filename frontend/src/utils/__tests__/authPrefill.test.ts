import { beforeEach, describe, expect, it } from "vitest";

import {
  clearAuthPrefillEmail,
  handOverOnPlainClick,
  peekAuthPrefillEmail,
  setAuthPrefillEmail,
} from "@/utils/authPrefill";

describe("authPrefill", () => {
  beforeEach(clearAuthPrefillEmail);

  it("is empty until something is handed over", () => {
    expect(peekAuthPrefillEmail()).toBe("");
  });

  it("hands over a trimmed address, and peeking doesn't use it up", () => {
    setAuthPrefillEmail("  dana@example.com ");
    expect(peekAuthPrefillEmail()).toBe("dana@example.com");
    expect(peekAuthPrefillEmail()).toBe("dana@example.com");
  });

  it("is gone once cleared", () => {
    setAuthPrefillEmail("dana@example.com");
    clearAuthPrefillEmail();
    expect(peekAuthPrefillEmail()).toBe("");
  });

  it("treats a blank address as nothing", () => {
    setAuthPrefillEmail("dana@example.com");
    setAuthPrefillEmail("   ");
    expect(peekAuthPrefillEmail()).toBe("");
  });
});

describe("handOverOnPlainClick", () => {
  const click = { button: 0, metaKey: false, altKey: false, ctrlKey: false, shiftKey: false };
  beforeEach(clearAuthPrefillEmail);

  it("hands the address over on a plain click", () => {
    handOverOnPlainClick("dana@example.com")(click);
    expect(peekAuthPrefillEmail()).toBe("dana@example.com");
  });

  it.each([
    { ...click, ctrlKey: true },
    { ...click, metaKey: true },
    { ...click, shiftKey: true },
    { ...click, altKey: true },
    { ...click, button: 1 },
  ])("leaves nothing behind for a click that opens another tab (%o)", (event) => {
    handOverOnPlainClick("dana@example.com")(event);
    expect(peekAuthPrefillEmail()).toBe("");
  });
});
