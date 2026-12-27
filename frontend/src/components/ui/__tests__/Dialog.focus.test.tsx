/**
 * Audit X4: the dialog prevented Radix's opening focus and moved none of its own, so focus
 * stayed on the button that opened it: Tab walked the page behind, and Escape left focus on
 * <body>.
 */
import { useState } from "react";

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { flushSync } from "react-dom";
import { describe, expect, it } from "vitest";

import "@/i18n";
import Dialog from "@/components/ui/Dialog";

function Harness({
  withField = false,
  inMenu = false,
  initialFocus,
  isFieldUnfocusable = false,
}: {
  withField?: boolean;
  inMenu?: boolean;
  initialFocus?: "field" | "dialog";
  isFieldUnfocusable?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [isMenuOpen, setIsMenuOpen] = useState(inMenu);
  const opener = (
    <button
      type="button"
      onClick={() => {
        // As a Radix menu item does: onSelect runs in flushSync, then the menu closes.
        flushSync(() => setOpen(true));
        setIsMenuOpen(false);
      }}
    >
      open
    </button>
  );
  return (
    <>
      <button type="button" aria-controls={isMenuOpen ? "menu-1" : undefined}>
        trigger
      </button>
      {inMenu ? (
        isMenuOpen && (
          <div role="menu" id="menu-1">
            {opener}
          </div>
        )
      ) : (
        opener
      )}
      <button type="button">outside</button>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title="Title"
        initialFocus={initialFocus}
        footer={<button type="button">delete</button>}
      >
        {withField && (
          <input
            aria-label="name"
            // A field the browser won't focus (display:none, a visually hidden file input).
            ref={(el) => {
              if (el && isFieldUnfocusable) el.focus = () => {};
            }}
          />
        )}
      </Dialog>
    </>
  );
}

function open() {
  const button = screen.getByRole("button", { name: "open" });
  button.focus();
  fireEvent.click(button);
  return button;
}

describe("Dialog focus", () => {
  it("starts on the first field", () => {
    render(<Harness withField />);
    open();
    expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "name" }));
  });

  it('with initialFocus="dialog", starts on the dialog even when it has a field', () => {
    // The job dialogs: their first field is a borderless title, where focus showed only a caret.
    render(<Harness withField initialFocus="dialog" />);
    open();
    expect(document.activeElement).toBe(screen.getByRole("dialog", { name: "Title" }));
  });

  it("falls back to the dialog when its first field can't take focus", () => {
    render(<Harness withField isFieldUnfocusable />);
    open();
    expect(document.activeElement).toBe(screen.getByRole("dialog", { name: "Title" }));
  });

  it("without a field, starts on the dialog itself (announced by its title), not a button", () => {
    render(<Harness />);
    open();
    expect(document.activeElement).toBe(screen.getByRole("dialog", { name: "Title" }));
  });

  it("keeps focus inside: focus moved out comes back", () => {
    render(<Harness withField />);
    open();
    const field = screen.getByRole("textbox", { name: "name" });
    // The page behind is outside the trap (Radix hides it, and refocuses on a focus escape).
    const outside = document.querySelector<HTMLButtonElement>("button:not([aria-controls])");
    outside?.focus();
    expect(screen.getByRole("dialog").contains(document.activeElement)).toBe(true);
    expect(document.activeElement).toBe(field);
  });

  // Radix restores focus a tick after the unmount, hence waitFor.
  it("returns focus to the button that opened it on Escape", async () => {
    render(<Harness withField />);
    const button = open();
    fireEvent.keyDown(document.activeElement as Element, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(button));
  });

  it("opened from a menu item, returns focus to the menu's button", async () => {
    render(<Harness inMenu />);
    open();
    expect(screen.queryByRole("menu")).toBeNull();
    fireEvent.keyDown(document.activeElement as Element, { key: "Escape" });
    const trigger = screen.getByRole("button", { name: "trigger" });
    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });
});
