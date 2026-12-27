import { AxiosError, type AxiosResponse } from "axios";
import { describe, expect, it } from "vitest";

import { resumeUploadErrorKey } from "../resumeUploadError";

function httpError(status: number): AxiosError {
  return new AxiosError("failed", "ERR", undefined, undefined, {
    status,
    data: {},
  } as AxiosResponse);
}

describe("resumeUploadErrorKey", () => {
  it.each([
    [400, "candidate:profile.resume.errors.invalidFile"],
    [422, "candidate:profile.resume.errors.invalidFile"],
    [413, "candidate:profile.resume.errors.tooLarge"],
    [429, "candidate:profile.resume.errors.tooMany"],
  ])("maps %i to its message", (status, key) => {
    expect(resumeUploadErrorKey(httpError(status))).toBe(key);
  });

  it("leaves other failures to the caller", () => {
    expect(resumeUploadErrorKey(httpError(500))).toBeNull();
    expect(resumeUploadErrorKey(new Error("offline"))).toBeNull();
  });
});
