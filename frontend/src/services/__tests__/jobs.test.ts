/**
 * #1217: CloudFront's SPA fallback turns an API 404 into a 200 carrying
 * index.html, so a missing job reached JobDetailPage as an HTML string and
 * crashed it. getPublicJob must surface that as the 404 the page handles.
 */
import axios from "axios";
import { describe, expect, it, vi } from "vitest";

import { getPublicJob } from "@/services/jobs";

const { mockGet } = vi.hoisted(() => ({ mockGet: vi.fn() }));
vi.mock("@/services/api", () => ({ default: { get: mockGet } }));

const EXISTING_JOB_ID = 43;
const MISSING_JOB_ID = 35;

function okResponse(data: unknown) {
  return { data, status: 200, statusText: "OK", headers: {}, config: { headers: {} } };
}

describe("getPublicJob", () => {
  it("returns the job for a JSON job payload", async () => {
    mockGet.mockResolvedValueOnce(okResponse({ id: EXISTING_JOB_ID, title: "x", created_at: "2026-11-20T10:00:00Z" }));
    await expect(getPublicJob(EXISTING_JOB_ID)).resolves.toMatchObject({ id: EXISTING_JOB_ID });
  });

  it.each([
    ["the SPA's index.html", "<!doctype html><html lang=\"he\"></html>"],
    ["an empty body", ""],
    ["null", null],
  ])("rejects %s as a 404", async (_label, body) => {
    mockGet.mockResolvedValueOnce(okResponse(body));
    const err = await getPublicJob(MISSING_JOB_ID).catch((e: unknown) => e);
    expect(axios.isAxiosError(err)).toBe(true);
    expect(axios.isAxiosError(err) && err.response?.status).toBe(404);
  });
});
