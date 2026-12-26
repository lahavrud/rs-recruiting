import { describe, expect, it } from "vitest";

import { LONG_WAIT_DAYS, splitJobs, splitWaiting, totalNew } from "@/components/admin/workspace/jobCounts";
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
  company_id: 1,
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

describe("splitJobs", () => {
  it("leads 'waiting' with jobs that have new candidates, by the oldest new one; backlog-only jobs follow", () => {
    // The API's order: oldest pending candidate first, then jobs with none pending.
    const pending = (n: number) => ({ PENDING_ADMIN_REVIEW: n });
    const backlog = job({ job_id: 1, counts: pending(1), new_candidates: [cand(1, 151)] });
    const older = job({ job_id: 2, counts: pending(2), new_candidates: [cand(2, 120), cand(3, 6)] });
    const newer = job({ job_id: 3, counts: pending(1), new_candidates: [cand(4, 2)] });
    const calls = job({ job_id: 4, counts: { PENDING_CONTACT: 1 } });
    const quiet = job({ job_id: 5, counts: { INTERVIEWING: 1 } });

    const { waiting, quiet: rest } = splitJobs([backlog, older, newer, calls, quiet], NOW);

    // "older" leads on its 6-day candidate (its 120-day one is backlog), then "newer".
    expect(waiting.map((j) => j.job_id)).toEqual([2, 3, 1, 4]);
    expect(rest.map((j) => j.job_id)).toEqual([5]);
  });
});

describe("totalNew", () => {
  it("counts recent candidates as new, the jobs they are on, and long-waiting ones apart", () => {
    const totals = totalNew(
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
