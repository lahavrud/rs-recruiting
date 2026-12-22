import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { trackEvent } from "@/utils/analytics";
import { saveConsent } from "@/utils/consent";

const fetchMock = vi.fn<typeof fetch>(() => Promise.resolve(new Response(null, { status: 204 })));

function collectCalls() {
  return fetchMock.mock.calls.filter(([url]) => url === "/api/analytics/collect");
}

beforeEach(() => {
  localStorage.clear();
  fetchMock.mockClear();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => vi.unstubAllGlobals());

describe("trackEvent waits for analytics consent", () => {
  it("sends nothing and writes no rs_cid before the visitor answers", () => {
    trackEvent("job_view", { job_id: 1 });
    expect(collectCalls()).toHaveLength(0);
    expect(localStorage.getItem("rs_cid")).toBeNull();
  });

  it("sends nothing after a refusal", () => {
    saveConsent({ analytics: false });
    trackEvent("job_view", { job_id: 1 });
    expect(collectCalls()).toHaveLength(0);
    expect(localStorage.getItem("rs_cid")).toBeNull();
  });

  it("sends once analytics is granted", () => {
    saveConsent({ analytics: true });
    trackEvent("job_view", { job_id: 1 });
    expect(collectCalls()).toHaveLength(1);
    expect(localStorage.getItem("rs_cid")).not.toBeNull();
  });

  it("starts when granted mid-session and stops when revoked", () => {
    trackEvent("job_view", { job_id: 1 });
    saveConsent({ analytics: true });
    trackEvent("apply_start", { job_id: 1 });
    saveConsent({ analytics: false });
    trackEvent("apply_submit", { job_id: 1 });

    const sent = collectCalls().map(([, init]) => JSON.parse(String(init?.body)).name);
    expect(sent).toEqual(["apply_start"]);
  });
});
