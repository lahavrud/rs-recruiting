import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import "@/i18n";
import Button from "@/components/ui/Button";
import ConfirmDialog from "@/components/ui/ConfirmDialog";
import { buttonClass, type ButtonVariant } from "@/components/ui/interaction";
import ActionButton from "@/pages/admin/job/components/ActionButton";

describe("a disabled primary Button in the admin theme", () => {
  it("gets the disabled styling (the tokens themselves are pinned in themeTokens.test.ts)", () => {
    render(
      <div data-theme="admin">
        <Button disabled>הזמנה</Button>
      </div>,
    );
    const cls = screen.getByRole("button").className;
    expect(screen.getByRole("button")).toBeDisabled();
    expect(cls).toContain("disabled:bg-action-disabled");
    expect(cls).toContain("disabled:text-on-action-disabled");
    expect(cls).toContain("disabled:cursor-not-allowed");

  });

  it("is what Links get too, from the same class string", () => {
    expect(buttonClass({ variant: "link", size: "control-sm" })).toContain("underline");
  });
});

describe("ActionButton while pending", () => {
  it("keeps its copper look (data-pending, not disabled) and ignores further presses", async () => {
    let calls = 0;
    render(
      <div data-theme="admin">
        <ActionButton label="אישור" doneLabel="נרשם" onPress={() => (calls++, new Promise<void>(() => undefined))} />
      </div>,
    );
    const btn = screen.getByRole("button", { name: "אישור" });
    fireEvent.pointerDown(btn);
    fireEvent.click(btn);
    fireEvent.click(btn);
    expect(calls).toBe(1);
    expect(btn).not.toBeDisabled();
    expect(btn).toHaveAttribute("aria-disabled", "true");
    expect(btn).toHaveAttribute("data-pending");
    expect(btn).toHaveAttribute("aria-busy", "true");
    expect(btn.className.split(" ")).toContain("bg-action");
    expect(btn.className).toContain("data-pending:hover:bg-action");
  });
});

describe("Button pending", () => {
  it("keeps the variant's colours, says it is busy, and swallows clicks", () => {
    let clicks = 0;
    const { rerender } = render(
      <Button pending onClick={() => clicks++}>
        שמירה
      </Button>,
    );
    const btn = screen.getByRole("button");
    fireEvent.click(btn);
    expect(clicks).toBe(0);
    expect(btn).not.toBeDisabled();
    expect(btn).toHaveAttribute("aria-disabled", "true");
    expect(btn).toHaveAttribute("aria-busy", "true");
    expect(btn).toHaveAttribute("data-pending");
    expect(btn.className.split(" ")).toContain("bg-action");
    expect(screen.getByText("שמירה")).toHaveClass("opacity-45");
    rerender(
      <Button pending={false} onClick={() => clicks++}>
        שמירה
      </Button>,
    );
    fireEvent.click(screen.getByRole("button"));
    expect(clicks).toBe(1);
    expect(screen.getByRole("button")).not.toHaveAttribute("data-pending");
  });

  it("is how ConfirmDialog shows its confirm button in flight", () => {
    render(
      <ConfirmDialog open onOpenChange={() => undefined} title="t" message="m" confirmLabel="אישור" variant="danger" isPending onConfirm={() => undefined} />,
    );
    const btn = screen.getByRole("button", { name: /טוען/ });
    expect(btn).toHaveAttribute("data-pending");
    expect(btn).not.toBeDisabled();
  });

  it("ActionButton in its done phase is aria-disabled (no give, not announced as pressable)", async () => {
    render(<ActionButton label="אישור" doneLabel="נרשם" onPress={() => Promise.resolve()} />);
    const btn = screen.getByRole("button", { name: "אישור" });
    fireEvent.pointerDown(btn);
    fireEvent.click(btn);
    const done = await screen.findByRole("button", { name: /נרשם/ });
    expect(done).toHaveAttribute("aria-disabled", "true");
    expect(done).not.toHaveAttribute("data-pending");
  });
});

const VARIANTS: ButtonVariant[] = ["primary", "secondary", "quiet", "outline", "link", "confirmed", "destructive", "dismiss", "ghost", "ghost-dim", "ghost-danger", "danger", "success"];

describe("the inactive look, on every variant", () => {
  it.each(VARIANTS)("%s cancels each hover and press change it has, and never keys on bare aria-disabled", (variant) => {
    const classes = buttonClass({ variant, size: "md" }).split(" ");
    expect(classes).toContain("data-inactive:cursor-not-allowed");
    for (const state of ["hover", "active"] as const) {
      // Each property a base `hover:`/`active:` rule changes (bg, border, text) has a data-inactive reset.
      const props = new Set(classes.filter((c) => c.startsWith(`${state}:`)).map((c) => c.split(":")[1].split("-")[0]));
      // The press give (active:scale) is cancelled for every aria-disabled control by the press preset.
      props.delete("scale");
      for (const prop of props) {
        expect(classes.some((c) => c.startsWith(`data-inactive:${state}:${prop}-`)), `${variant} ${state}:${prop}`).toBe(true);
      }
    }
    expect(classes.some((c) => c.startsWith("aria-disabled:") && !c.startsWith("aria-disabled:active:scale") && !c.startsWith("aria-disabled:cursor"))).toBe(false);
    // Dimmed or neutral-filled, but only under data-inactive.
    expect(classes.filter((c) => c.includes("opacity") && !c.startsWith("disabled:")).every((c) => c.startsWith("data-inactive:"))).toBe(true);
  });

  it("is what CvZoomBar's at-limit quiet buttons use: dimmer, no wash", () => {
    const classes = buttonClass({ variant: "quiet", size: "icon" }).split(" ");
    // Dimmed by its colour, never `opacity`: opacity would dim the Tooltip inside it too and make the
    // button a stacking context the CV canvas painted over (review of #1350).
    expect(classes).toContain("data-inactive:text-fg-muted/40");
    expect(classes).toContain("data-inactive:hover:text-fg-muted/40");
    expect(classes.some((c) => c.includes("opacity"))).toBe(false);
    expect(classes).toContain("data-inactive:hover:bg-transparent");
    expect(classes).toContain("data-inactive:active:bg-transparent");
  });

  it("leaves a quiet ActionButton holding its confirmation at full opacity (the Verdict's company drop)", async () => {
    render(
      <div data-theme="admin">
        <ActionButton variant="quiet" label="הסרה" doneLabel="הוסר" onPress={() => Promise.resolve()} />
      </div>,
    );
    const btn = screen.getByRole("button", { name: "הסרה" });
    fireEvent.pointerDown(btn);
    fireEvent.click(btn);
    const done = await screen.findByRole("button", { name: /הוסר/ });
    expect(done).toHaveAttribute("aria-disabled", "true");
    expect(done).not.toHaveAttribute("data-inactive");
    expect(done).not.toBeDisabled();
    // jsdom applies no Tailwind, so check the rules: each one that dims needs data-inactive or `disabled`,
    // and the done button has neither (`data-inactive` is set only by `Button inactive`).
    const dimming = done.className.split(" ").filter((c) => c.includes("opacity"));
    expect(dimming.every((c) => c.startsWith("data-inactive:") || c.startsWith("disabled:"))).toBe(true);
  });
});

describe("Button inactive", () => {
  it("ignores activation (Enter and Space reach a button as a click), keeps focus, and says it is unavailable", () => {
    let clicks = 0;
    render(
      <Button inactive onClick={() => clicks++}>
        שמירה
      </Button>,
    );
    const btn = screen.getByRole("button");
    btn.focus();
    fireEvent.click(btn);
    fireEvent.click(btn);
    expect(clicks).toBe(0);
    expect(btn).toHaveFocus();
    expect(btn).not.toBeDisabled();
    expect(btn).toHaveAttribute("aria-disabled", "true");
    expect(btn).toHaveAttribute("data-inactive");
    expect(btn).not.toHaveAttribute("aria-busy");
  });

  it("is pressable again when it turns off", () => {
    let clicks = 0;
    const { rerender } = render(
      <Button inactive onClick={() => clicks++}>
        שמירה
      </Button>,
    );
    rerender(<Button inactive={false} onClick={() => clicks++}>שמירה</Button>);
    fireEvent.click(screen.getByRole("button"));
    expect(clicks).toBe(1);
    expect(screen.getByRole("button")).not.toHaveAttribute("data-inactive");
    expect(screen.getByRole("button")).not.toHaveAttribute("aria-disabled");
  });

  it("is a trigger of its own: a pending Button carries aria-disabled but not data-inactive, so keeps its look", () => {
    render(<Button pending>שמירה</Button>);
    const btn = screen.getByRole("button");
    expect(btn).toHaveAttribute("aria-disabled", "true");
    expect(btn).not.toHaveAttribute("data-inactive");
    // The neutral fill is keyed on data-inactive, never on aria-disabled.
    expect(btn.className).toContain("data-inactive:bg-action-disabled");
    expect(btn.className).not.toContain("aria-disabled:bg-action-disabled");
  });

  it.each(VARIANTS)("%s: inactive ignores click, keeps focus, and pending wins when both are set", (variant) => {
    let clicks = 0;
    const { rerender } = render(
      <Button variant={variant} inactive onClick={() => clicks++}>
        x
      </Button>,
    );
    const btn = screen.getByRole("button");
    btn.focus();
    fireEvent.click(btn);
    expect(clicks).toBe(0);
    expect(btn).toHaveFocus();
    expect(btn).toHaveAttribute("data-inactive");
    rerender(
      <Button variant={variant} inactive pending onClick={() => clicks++}>
        x
      </Button>,
    );
    const both = screen.getByRole("button");
    expect(both).toHaveAttribute("data-pending");
    expect(both).toHaveAttribute("aria-busy", "true");
    expect(both).not.toHaveAttribute("data-inactive");
    expect(both).toHaveFocus();
    fireEvent.click(both);
    expect(clicks).toBe(0);
  });
});
