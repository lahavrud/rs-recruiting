import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import "@/i18n";
import Button from "@/components/ui/Button";
import ConfirmDialog from "@/components/ui/ConfirmDialog";
import { buttonClass } from "@/components/ui/interaction";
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

describe("the quiet at-limit look", () => {
  it("is opt-in through data-limit: aria-disabled alone dims nothing", () => {
    const classes = buttonClass({ variant: "quiet", size: "icon" }).split(" ");
    expect(classes).toContain("data-limit:opacity-40");
    expect(classes.filter((c) => c.includes("opacity"))).toEqual(["data-limit:opacity-40"]);
    expect(classes.some((c) => c.startsWith("aria-disabled:") && !c.startsWith("aria-disabled:active:scale") && !c.startsWith("aria-disabled:cursor"))).toBe(false);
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
    expect(done).not.toHaveAttribute("data-limit");
    expect(done).not.toBeDisabled();
    // jsdom applies no Tailwind, so check the rules: each one that dims needs data-limit or `disabled`,
    // and the done button has neither.
    const dimming = done.className.split(" ").filter((c) => c.includes("opacity"));
    expect(dimming.every((c) => c.startsWith("data-limit:") || c.startsWith("disabled:"))).toBe(true);
  });
});
