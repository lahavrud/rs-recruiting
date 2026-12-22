import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { useFetch } from "@/hooks/useFetch";

describe("useFetch reload", () => {
  it("re-runs a failed fetch and clears the error on success", async () => {
    const fn = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce("ok");
    const { result } = renderHook(() => useFetch(fn, []));

    await waitFor(() => expect(result.current.error).toBeInstanceOf(Error));
    expect(result.current.data).toBeNull();

    act(() => result.current.reload());
    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(result.current.data).toBe("ok"));
    expect(result.current.error).toBeNull();
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it("keeps the same reload function across renders", async () => {
    const { result, rerender } = renderHook(() => useFetch(async () => 1, []));
    const first = result.current.reload;
    await waitFor(() => expect(result.current.data).toBe(1));
    rerender();
    expect(result.current.reload).toBe(first);
  });
});
