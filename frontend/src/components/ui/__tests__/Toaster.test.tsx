import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import Toaster from "@/components/ui/Toaster";
import { ToastProvider } from "@/contexts/ToastContext";
import { useToast } from "@/hooks/useToast";
import { useToastOffset } from "@/hooks/useToastOffset";

const SHORT_MS = 1000;
const LONG_MS = 5000;

function Harness({ lift = false }: { lift?: boolean }) {
  const toast = useToast();
  useToastOffset("6rem", lift);
  return (
    <button type="button" onClick={() => toast.info("נשמר", SHORT_MS, { label: "ביטול", onClick: () => undefined })}>
      show
    </button>
  );
}

function setup(lift = false) {
  render(
    <ToastProvider>
      <Harness lift={lift} />
      <Toaster />
    </ToastProvider>,
  );
  fireEvent.click(screen.getByText("show"));
}

describe("Toaster", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("sits a logical gap from the start edge (class exists in Tailwind v4)", () => {
    setup();
    expect(screen.getByRole("region")).toHaveClass("start-6");
  });

  it("expires on time, but not while hovered or focused", () => {
    setup();
    const toast = screen.getByRole("status");
    fireEvent.mouseEnter(toast);
    act(() => vi.advanceTimersByTime(LONG_MS));
    expect(screen.getByText("נשמר")).toBeInTheDocument();
    fireEvent.mouseLeave(toast);
    act(() => vi.advanceTimersByTime(LONG_MS));
    expect(screen.queryByText("נשמר")).not.toBeInTheDocument();
  });

  it("holds while the action has focus", () => {
    setup();
    fireEvent.focus(screen.getByRole("button", { name: "ביטול" }));
    act(() => vi.advanceTimersByTime(LONG_MS));
    expect(screen.getByText("נשמר")).toBeInTheDocument();
  });

  it("lifts above a page's bar only while that page asks", () => {
    setup(true);
    expect(screen.getByRole("region").style.bottom).toBe("6rem");
  });

  it("sits at the default distance otherwise", () => {
    setup(false);
    expect(screen.getByRole("region").style.bottom).toBe("1.5rem");
  });
});
