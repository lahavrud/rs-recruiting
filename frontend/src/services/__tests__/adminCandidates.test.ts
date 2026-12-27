import { AxiosError, type InternalAxiosRequestConfig } from "axios";
import { describe, expect, it, vi } from "vitest";

import he from "@/locales/he/admin.json";
import { DELETE_FAILURE_KEYS, deleteFailureKind } from "@/services/adminCandidates";

vi.mock("@/services/api", () => ({ default: {} }));

function apiError(status: number): AxiosError {
  return new AxiosError("x", "ERR_BAD_REQUEST", undefined, undefined, {
    status,
    statusText: "",
    headers: {},
    config: { headers: {} } as InternalAxiosRequestConfig,
    data: {},
  });
}

describe("deleteFailureKind", () => {
  it.each([
    [409, "alreadyDeleted"],
    [404, "notFound"],
    [500, "failed"],
  ])("maps %i to %s", (status, kind) => {
    expect(deleteFailureKind(apiError(status))).toBe(kind);
  });

  it("treats a non-HTTP error as a plain failure", () => {
    expect(deleteFailureKind(new Error("network"))).toBe("failed");
  });

  it("points every kind at a Hebrew string that exists", () => {
    for (const key of Object.values(DELETE_FAILURE_KEYS)) {
      const path = key.replace("admin:", "").split(".");
      const value = path.reduce<unknown>(
        (node, part) => (node as Record<string, unknown> | undefined)?.[part],
        he,
      );
      expect(typeof value, key).toBe("string");
    }
  });
});
