import { AxiosError, AxiosHeaders } from "axios";

import {
  checkClaimPasswords,
  describeServerError,
  normalizeLinkedInUrl,
  validateField,
} from "../applicationUtils";

import type { TFunction } from "i18next";

// Identity t(): assertions read the translation key that would be shown.
const t = ((key: string) => key) as unknown as TFunction;

function axiosError(status: number, detail: unknown): AxiosError {
  const headers = new AxiosHeaders();
  return new AxiosError("request failed", "ERR_BAD_REQUEST", undefined, undefined, {
    status,
    statusText: "",
    headers,
    config: { headers },
    data: { detail },
  });
}

describe("validateField linkedin_url (mirrors the server rule, #1216)", () => {
  it.each([
    "https://linkedin.com/in/someone",
    "https://www.linkedin.com/in/someone",
    "https://il.linkedin.com/in/someone",
  ])("accepts %s", (url) => {
    expect(validateField(t, "linkedin_url", url)).toBeNull();
  });

  it("allows an empty value (the field is optional)", () => {
    expect(validateField(t, "linkedin_url", "")).toBeNull();
  });

  it.each(["http://linkedin.com/in/someone", "linkedin.com/in/someone"])(
    "accepts %s (upgraded to https like the server does)",
    (url) => {
      expect(validateField(t, "linkedin_url", url)).toBeNull();
    },
  );

  it("rejects other schemes", () => {
    expect(validateField(t, "linkedin_url", "ftp://linkedin.com/in/someone")).toBe(
      "publicJobs:application.validation.urlProtocol",
    );
  });

  it.each(["https://evillinkedin.com/in/x", "https://linkedin.com.evil.io/in/x"])(
    "rejects look-alike host %s",
    (url) => {
      expect(validateField(t, "linkedin_url", url)).toBe(
        "publicJobs:application.validation.urlLinkedin",
      );
    },
  );
});

describe("describeServerError 422 invalid_fields", () => {
  it("shows the message for the first invalid field", () => {
    const err = axiosError(422, { error_code: "invalid_fields", fields: ["linkedin_url"] });
    expect(describeServerError(t, err)).toBe("publicJobs:application.validation.urlLinkedin");
  });

  it("falls back to the generic message for other 422s", () => {
    expect(describeServerError(t, axiosError(422, "resume_required"))).toBe(
      "publicJobs:application.errors.generic",
    );
  });
});

describe("normalizeLinkedInUrl", () => {
  it.each([
    ["http://linkedin.com/in/a", "https://linkedin.com/in/a"],
    ["HTTP://www.linkedin.com/in/a", "https://www.linkedin.com/in/a"],
    ["  linkedin.com/in/a ", "https://linkedin.com/in/a"],
    ["https://linkedin.com/in/a", "https://linkedin.com/in/a"],
    ["ftp://linkedin.com/in/a", "ftp://linkedin.com/in/a"],
    ["", ""],
  ])("%s → %s", (input, expected) => {
    expect(normalizeLinkedInUrl(input)).toBe(expected);
  });
});

describe("checkClaimPasswords (site audit B1: point at the field at fault)", () => {
  it("blames the password field when it is empty, not the empty confirmation", () => {
    expect(checkClaimPasswords(t, "", "")).toEqual({
      field: "claim_password",
      message: "publicJobs:application.validation.passwordMin",
    });
  });

  it("blames the password field when it is weak, even if the two match", () => {
    expect(checkClaimPasswords(t, "abc", "abc")?.field).toBe("claim_password");
  });

  it("blames the confirmation on a mismatch of a valid password", () => {
    expect(checkClaimPasswords(t, "Strong-Pass-1", "Strong-Pass-2")).toEqual({
      field: "claim_password_confirm",
      message: "publicJobs:application.validation.passwordMismatch",
    });
  });

  it("passes a valid, matching pair", () => {
    expect(checkClaimPasswords(t, "Strong-Pass-1", "Strong-Pass-1")).toBeNull();
  });
});
