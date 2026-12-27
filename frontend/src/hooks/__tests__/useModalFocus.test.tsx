/**
 * Audit X5/P5/P4: the phone menus and the jobs filter drawer left focus on their button, let Tab
 * walk the page behind them, ignored Escape and never gave focus back.
 */
import { useRef, useState } from "react";

import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useModalFocus } from "@/hooks/useModalFocus";

function Harness({ closeWhen }: { closeWhen?: string }) {
  const [open, setOpen] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const scrimRef = useRef<HTMLDivElement>(null);
  useModalFocus({ open, onClose: () => setOpen(false), keep: [panelRef, scrimRef], closeWhen });
  return (
    <div>
      <header>
        <button type="button" onClick={() => setOpen(true)}>
          menu
        </button>
      </header>
      <main>
        <a href="/x">page link</a>
      </main>
      <div ref={scrimRef} data-testid="scrim" />
      <div ref={panelRef} data-testid="panel" inert={!open}>
        <button type="button">first</button>
        <button type="button">second</button>
      </div>
    </div>
  );
}

function stubMedia(initial: boolean) {
  const listeners = new Set<() => void>();
  const mql = {
    matches: initial,
    addEventListener: (_: string, fn: () => void) => listeners.add(fn),
    removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
  };
  vi.stubGlobal("matchMedia", () => mql);
  return (matches: boolean) => {
    mql.matches = matches;
    act(() => listeners.forEach((fn) => fn()));
  };
}

function openMenu() {
  const button = screen.getByRole("button", { name: "menu" });
  button.focus();
  fireEvent.click(button);
  return button;
}

afterEach(() => vi.unstubAllGlobals());

describe("useModalFocus", () => {
  it("moves focus into the panel on open", () => {
    render(<Harness />);
    openMenu();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "first" }));
  });

  it("makes the rest of the page inert while open, so Tab stays in the panel", () => {
    render(<Harness />);
    openMenu();
    expect(screen.getByText("page link").closest("main")).toHaveAttribute("inert");
    expect(screen.getByRole("button", { name: "menu" }).closest("header")).toHaveAttribute("inert");
    expect(screen.getByTestId("panel")).not.toHaveAttribute("inert");
    // The scrim still takes the click that closes it.
    expect(screen.getByTestId("scrim")).not.toHaveAttribute("inert");
  });

  it("closes on Escape, gives the page back and returns focus to the button", () => {
    render(<Harness />);
    const button = openMenu();
    fireEvent.keyDown(document.activeElement as Element, { key: "Escape" });
    expect(screen.getByTestId("panel")).toHaveAttribute("inert");
    expect(screen.getByText("page link").closest("main")).not.toHaveAttribute("inert");
    expect(button.closest("header")).not.toHaveAttribute("inert");
    expect(document.activeElement).toBe(button);
  });

  it("leaves an Escape that something inside already handled", () => {
    render(<Harness />);
    openMenu();
    const first = screen.getByRole("button", { name: "first" });
    first.addEventListener("keydown", (e) => e.preventDefault());
    fireEvent.keyDown(first, { key: "Escape" });
    expect(screen.getByTestId("panel")).not.toHaveAttribute("inert");
  });

  it("closes when the screen grows past the overlay's breakpoint", () => {
    const setMatches = stubMedia(false);
    render(<Harness closeWhen="(min-width: 48rem)" />);
    openMenu();
    expect(screen.getByTestId("panel")).not.toHaveAttribute("inert");
    setMatches(true);
    expect(screen.getByTestId("panel")).toHaveAttribute("inert");
    expect(screen.getByText("page link").closest("main")).not.toHaveAttribute("inert");
  });
});
