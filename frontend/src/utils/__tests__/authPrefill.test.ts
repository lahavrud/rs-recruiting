import { beforeEach, describe, expect, it } from "vitest";

import {
  clearAuthPrefillEmail,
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
