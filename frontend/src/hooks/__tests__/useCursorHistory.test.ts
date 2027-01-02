import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { useCursorHistory } from "@/hooks/useCursorHistory";

describe("useCursorHistory", () => {
  it("asks for the first page again on reload after it failed", async () => {
    const fetchPage = vi
      .fn()
      .mockRejectedValueOnce(new Error("down"))
      .mockResolvedValueOnce({ items: [{ id: 1 }], next_cursor: null });
    const { result } = renderHook(() => useCursorHistory(7, fetchPage));
    await waitFor(() => expect(result.current.error).toBe(true));

    act(() => result.current.reload());
    expect(result.current.error).toBe(false);
    expect(result.current.events).toBeNull();
    await waitFor(() => expect(result.current.events).toEqual([{ id: 1 }]));
    expect(fetchPage).toHaveBeenCalledTimes(2);
  });
});
