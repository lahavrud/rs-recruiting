import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockCount } = vi.hoisted(() => ({ mockCount: vi.fn() }));
vi.mock("@/services/adminCompanies", () => ({ getPendingCompanyCount: mockCount }));

import {
  reloadPendingCompanies,
  resetPendingCompaniesCache,
  usePendingCompanies,
} from "@/hooks/usePendingCompanies";

const flush = () => new Promise((r) => setTimeout(r, 0));

describe("pending companies store", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetPendingCompaniesCache();
  });

  it("a loaded 0 is an answer, not a load in progress", async () => {
    mockCount.mockResolvedValue(0);
    const { result } = renderHook(() => usePendingCompanies());
    await act(flush);
    expect(result.current).toMatchObject({ data: 0, loading: false, error: null });
  });

  it("components that mount together share one request; a reload asks again", async () => {
    mockCount.mockResolvedValueOnce(2).mockResolvedValueOnce(1);
    const a = renderHook(() => usePendingCompanies());
    const b = renderHook(() => usePendingCompanies());
    await act(flush);
    expect(mockCount).toHaveBeenCalledTimes(1);
    expect(b.result.current.data).toBe(2);
    await act(async () => reloadPendingCompanies());
    expect(a.result.current.data).toBe(1);
    expect(b.result.current.data).toBe(1);
  });

  it("does not fetch when disabled (non-admin roles)", async () => {
    const { result } = renderHook(() => usePendingCompanies(false));
    await act(flush);
    expect(mockCount).not.toHaveBeenCalled();
    expect(result.current.loading).toBe(false);
  });
});
