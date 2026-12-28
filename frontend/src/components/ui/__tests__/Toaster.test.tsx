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

  // A failed delete toasts from inside the stacked confirmation (overlay z-[55], content z-[56]).
  it("sits above a stacked dialog's overlay, below the CV viewer", () => {
    setup();
    expect(screen.getByRole("region")).toHaveClass("z-[60]");
  });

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

  it("does not count the elapsed time twice when focus follows hover", () => {
    setup();
    const toast = screen.getByRole("status");
    act(() => vi.advanceTimersByTime(600));
    fireEvent.mouseEnter(toast);
    act(() => vi.advanceTimersByTime(2000));
    fireEvent.focus(screen.getByRole("button", { name: "ביטול" }));
    fireEvent.mouseLeave(toast);
    // focus still holds it
    act(() => vi.advanceTimersByTime(LONG_MS));
    expect(screen.getByText("נשמר")).toBeInTheDocument();
    fireEvent.blur(screen.getByRole("button", { name: "ביטול" }));
    // 1000 - 600 = 400 ms were left, floored to the 3 s a held toast gets back: gone after 3 s, not before
    act(() => vi.advanceTimersByTime(2900));
    expect(screen.getByText("נשמר")).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(200));
    expect(screen.queryByText("נשמר")).not.toBeInTheDocument();
  });

  it("stays held when the mouse leaves while focus is still inside", () => {
    setup();
    const toast = screen.getByRole("status");
    fireEvent.focus(screen.getByRole("button", { name: "ביטול" }));
    fireEvent.mouseEnter(toast);
    fireEvent.mouseLeave(toast);
    act(() => vi.advanceTimersByTime(LONG_MS * 2));
    expect(screen.getByText("נשמר")).toBeInTheDocument();
  });

  it("releases the hover when the pointer leaves straight onto an iframe (no mouseleave arrives)", () => {
    setup();
    const toast = screen.getByRole("status");
    fireEvent.mouseEnter(toast);
    // out of the toast to nothing in this document: relatedTarget is null
    fireEvent.pointerOut(toast, { relatedTarget: null });
    act(() => vi.advanceTimersByTime(LONG_MS));
    expect(screen.queryByText("נשמר")).not.toBeInTheDocument();
  });

  it("keeps the hover while the pointer moves between the toast's own children", () => {
    setup();
    const toast = screen.getByRole("status");
    fireEvent.mouseEnter(toast);
    fireEvent.pointerOut(toast, { relatedTarget: screen.getByRole("button", { name: "ביטול" }) });
    act(() => vi.advanceTimersByTime(LONG_MS));
    expect(screen.getByText("נשמר")).toBeInTheDocument();
  });

  it("releases the hover when the window loses focus", () => {
    setup();
    fireEvent.mouseEnter(screen.getByRole("status"));
    fireEvent.blur(window);
    act(() => vi.advanceTimersByTime(LONG_MS));
    expect(screen.queryByText("נשמר")).not.toBeInTheDocument();
  });
});
