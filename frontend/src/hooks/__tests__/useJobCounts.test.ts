import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockCounts } = vi.hoisted(() => ({ mockCounts: vi.fn() }));
vi.mock("@/services/adminJobs", () => ({ getJobApplicationCounts: mockCounts }));

import { reloadJobCounts, resetJobCountsCache, useJobCounts } from "@/hooks/useJobCounts";

const row = (n: number) => [{ job_id: 1, title: "a", job_status: "PUBLISHED", counts: { PENDING_ADMIN_REVIEW: n }, new_candidates: [] }];
const flush = () => new Promise((r) => setTimeout(r, 0));

describe("job counts store", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetJobCountsCache();
  });

  it("a reload after a change starts a new request even when one is in flight", async () => {
    let first!: (v: unknown) => void;
    mockCounts.mockImplementationOnce(() => new Promise((r) => (first = r)));
    mockCounts.mockResolvedValue(row(1));
    reloadJobCounts(); // e.g. the reload after move 1
    reloadJobCounts(); // the reload after move 2, while the first is still in flight
    first(row(2));
    await flush();
    expect(mockCounts).toHaveBeenCalledTimes(2);
  });

  it("the newest request wins when an older answer lands after it", async () => {
    let older!: (v: unknown) => void;
    mockCounts.mockImplementationOnce(() => new Promise((r) => (older = r)));
    mockCounts.mockResolvedValueOnce(row(5));
    const { result } = renderHook(() => useJobCounts());
    act(() => reloadJobCounts());
    await act(flush);
    expect(result.current.data?.[0].counts.PENDING_ADMIN_REVIEW).toBe(5);
    await act(async () => older(row(9)));
    expect(result.current.data?.[0].counts.PENDING_ADMIN_REVIEW).toBe(5);
  });

  it("an answer that lands after the cache was reset (logout) is ignored", async () => {
    let late!: (v: unknown) => void;
    mockCounts.mockImplementationOnce(() => new Promise((r) => (late = r)));
    const { result } = renderHook(() => useJobCounts());
    act(() => resetJobCountsCache());
    await act(async () => late(row(3)));
    expect(result.current.data).toBeNull();
  });
});
