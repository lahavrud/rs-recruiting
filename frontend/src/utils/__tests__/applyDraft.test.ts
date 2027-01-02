/**
 * The apply form's draft store (#1366): memory only, one per job, restored
 * only on Back/Forward to the entry it was left from (or after signing in as
 * the account that refused a guest), gone after 30 minutes and on logout.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  applyDraftReturnJobId,
  clearApplyDraft,
  clearApplyDrafts,
  DRAFT_TTL_MS,
  keepApplyDraft,
  peekApplyDraft,
  type ApplyDraft,
} from "@/utils/applyDraft";

const cv = new File(["%PDF-1.4"], "cv.pdf", { type: "application/pdf" });

function draftOf(overrides: Partial<ApplyDraft> = {}): ApplyDraft {
  return {
    form: {
      full_name: "דנה כהן",
      email: "Dana@example.com",
      phone: "0501234567",
      linkedin_url: "",
      service_concept: "שירות מכל הלב",
      salary_expectations: "",
      growth_area: "",
      strength: "",
    },
    resumeFile: cv,
    step: 3,
    maxStep: 3,
    isPrivacyAccepted: true,
    isTermsAccepted: true,
    refusal: { kind: "accountExists", email: "Dana@example.com" },
    ...overrides,
  };
}

const GUEST = { session: null, isCandidate: false };
const back = (entryKey: string) => ({ entryKey, isHistoryMove: true, ...GUEST });

describe("applyDraft", () => {
  beforeEach(() => {
    clearApplyDrafts();
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("comes back whole, CV included, on Back to the entry it was left from", () => {
    keepApplyDraft(11, draftOf(), { entryKey: "k1", owner: null });

    const restored = peekApplyDraft(11, back("k1"));
    expect(restored).toEqual(draftOf());
    expect(restored?.resumeFile).toBe(cv);
  });

  it("peeking doesn't take it (a render may run twice); clearing does", () => {
    keepApplyDraft(11, draftOf(), { entryKey: "k1", owner: null });
    expect(peekApplyDraft(11, back("k1"))).not.toBeNull();
    expect(peekApplyDraft(11, back("k1"))).not.toBeNull();

    clearApplyDraft(11);
    expect(peekApplyDraft(11, back("k1"))).toBeNull();
  });

  it("is kept per job", () => {
    keepApplyDraft(11, draftOf(), { entryKey: "k1", owner: null });
    keepApplyDraft(12, draftOf({ step: 2, refusal: null }), {
      entryKey: "k2",
      owner: null,
    });

    expect(peekApplyDraft(12, back("k1"))).toBeNull();
    expect(peekApplyDraft(12, back("k2"))?.step).toBe(2);
    clearApplyDraft(12);
    expect(peekApplyDraft(11, back("k1"))?.step).toBe(3);
  });

  it("a fresh visit (a link, not Back) or another history entry starts empty", () => {
    keepApplyDraft(11, draftOf(), { entryKey: "k1", owner: null });

    expect(peekApplyDraft(11, { ...back("k1"), isHistoryMove: false })).toBeNull();
    expect(peekApplyDraft(11, back("k9"))).toBeNull();
  });

  it("is gone after 30 minutes", () => {
    keepApplyDraft(11, draftOf(), { entryKey: "k1", owner: null });
    vi.advanceTimersByTime(DRAFT_TTL_MS);
    expect(peekApplyDraft(11, back("k1"))).not.toBeNull();
    vi.advanceTimersByTime(1);
    expect(peekApplyDraft(11, back("k1"))).toBeNull();
    expect(applyDraftReturnJobId()).toBeNull();
  });

  it("is all gone on logout", () => {
    keepApplyDraft(11, draftOf(), { entryKey: "k1", owner: null });
    keepApplyDraft(12, draftOf(), { entryKey: "k2", owner: null });
    clearApplyDrafts();
    expect(peekApplyDraft(11, back("k1"))).toBeNull();
    expect(peekApplyDraft(12, back("k2"))).toBeNull();
  });

  it("comes back only to the person who left it", () => {
    keepApplyDraft(11, draftOf({ refusal: null }), {
      entryKey: "k1",
      owner: "dana@example.com",
    });

    expect(peekApplyDraft(11, back("k1"))).toBeNull();
    expect(
      peekApplyDraft(11, {
        ...back("k1"),
        session: "other@example.com",
        isCandidate: true,
      }),
    ).toBeNull();
    expect(
      peekApplyDraft(11, {
        ...back("k1"),
        session: "dana@example.com",
        isCandidate: true,
      }),
    ).not.toBeNull();
  });

  it("follows a guest into the account that refused them, without the refusal", () => {
    keepApplyDraft(11, draftOf(), { entryKey: "k1", owner: null });
    // The sign-in's redirect lands on a new entry: not a history move.
    const signedIn = {
      entryKey: "k7",
      isHistoryMove: false,
      session: " dana@EXAMPLE.com",
      isCandidate: true,
    };

    expect(peekApplyDraft(11, signedIn)).toEqual({ ...draftOf(), refusal: null });
    expect(
      peekApplyDraft(11, { ...signedIn, session: "someone@example.com" }),
    ).toBeNull();
    expect(peekApplyDraft(11, { ...signedIn, isCandidate: false })).toBeNull();
  });

  it("doesn't follow a guest into an account when nothing refused them", () => {
    keepApplyDraft(11, draftOf({ refusal: null }), { entryKey: "k1", owner: null });
    expect(
      peekApplyDraft(11, {
        entryKey: "k7",
        isHistoryMove: false,
        session: "dana@example.com",
        isCandidate: true,
      }),
    ).toBeNull();
  });

  it("names the job a password reset should return to: a guest's, waiting at the account page", () => {
    expect(applyDraftReturnJobId()).toBeNull();
    keepApplyDraft(12, draftOf({ refusal: null }), { entryKey: "k2", owner: null });
    expect(applyDraftReturnJobId()).toBeNull();
    keepApplyDraft(11, draftOf(), { entryKey: "k1", owner: null });
    expect(applyDraftReturnJobId()).toBe(11);
  });

  it("ignores a job id that isn't one", () => {
    keepApplyDraft(Number.NaN, draftOf(), { entryKey: "k1", owner: null });
    expect(applyDraftReturnJobId()).toBeNull();
  });
});
