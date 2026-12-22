import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import Toaster from "@/components/ui/Toaster";
import { ToastProvider } from "@/contexts/ToastContext";
import { useToast } from "@/hooks/useToast";

const SIX_SECONDS = 6000;

function Harness({ tick }: { tick: number }) {
  const toast = useToast();
  return (
    <button
      type="button"
      data-tick={tick}
      onClick={() => toast.info("נרשם", SIX_SECONDS, { label: "ביטול", onClick: () => undefined })}
    >
      go
    </button>
  );
}

describe("toast with an action", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("expires after its duration even when the parent re-renders meanwhile", () => {
    const { rerender } = render(
      <ToastProvider>
        <Harness tick={0} />
        <Toaster />
      </ToastProvider>,
    );
    act(() => screen.getByRole("button", { name: "go" }).click());
    expect(screen.getByRole("button", { name: "ביטול" })).toBeInTheDocument();
    for (let i = 1; i <= 4; i++) {
      act(() => void vi.advanceTimersByTime(SIX_SECONDS / 5));
      rerender(
        <ToastProvider>
          <Harness tick={i} />
          <Toaster />
        </ToastProvider>,
      );
    }
    act(() => void vi.advanceTimersByTime(SIX_SECONDS / 5 + 1));
    expect(screen.queryByRole("button", { name: "ביטול" })).not.toBeInTheDocument();
  });
});
