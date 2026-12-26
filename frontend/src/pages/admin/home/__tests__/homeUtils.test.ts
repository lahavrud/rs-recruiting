import { describe, expect, it } from "vitest";

import { homeTotals, LONG_WAIT_DAYS, splitWaiting } from "@/pages/admin/home/homeUtils";
import type { JobApplicationCounts, NewCandidate } from "@/types/jobs";

// Local noon, so calendar-day arithmetic is not at the mercy of the test's time zone.
const NOW = new Date(2026, 11, 26, 12);
const daysAgo = (d: number) => new Date(2026, 11, 26 - d, 9).toISOString();

const cand = (id: number, days: number): NewCandidate => ({
  application_id: id,
  candidate_id: id,
  full_name: `c${id}`,
  applied_at: daysAgo(days),
});

const job = (over: Partial<JobApplicationCounts>): JobApplicationCounts => ({
  job_id: 1,
  title: "j",
  job_status: "PUBLISHED",
  company_name: "co",
  counts: {},
  new_candidates: [],
  last_application_at: null,
  stale: false,
  ...over,
});

describe("splitWaiting", () => {
  it("keeps a candidate new up to the day before LONG_WAIT_DAYS, and moves it on that day", () => {
    const { recent, long } = splitWaiting(
      [cand(1, LONG_WAIT_DAYS + 121), cand(2, LONG_WAIT_DAYS), cand(3, LONG_WAIT_DAYS - 1), cand(4, 0)],
      NOW,
    );
    expect(recent.map((c) => c.application_id)).toEqual([3, 4]);
    // The API's order (oldest first) survives the split.
    expect(long.map((c) => c.application_id)).toEqual([1, 2]);
  });
});

describe("homeTotals", () => {
  it("counts recent candidates as new, the jobs they are on, and long-waiting ones apart", () => {
    const totals = homeTotals(
      [
        job({ job_id: 1, new_candidates: [cand(1, 151), cand(2, 3), cand(3, 0)] }),
        job({ job_id: 2, new_candidates: [cand(4, 40), cand(5, 37)] }),
        job({ job_id: 3, new_candidates: [cand(6, 1)] }),
        // Only open jobs count.
        job({ job_id: 4, job_status: "CLOSED", new_candidates: [cand(7, 1), cand(8, 90)] }),
      ],
      NOW,
    );
    expect(totals).toEqual({ candidates: 3, jobs: 2, longWaiting: 3 });
  });
});
