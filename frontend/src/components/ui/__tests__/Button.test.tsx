import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import "@/i18n";
import Button from "@/components/ui/Button";
import { buttonClass } from "@/components/ui/buttonStyles";
import ActionButton from "@/pages/admin/job/components/ActionButton";

 
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const css = readFileSync(resolve(__dirname, "../../../index.css"), "utf8");
/** The body of a CSS rule that starts with `selector {`. */
function ruleBody(selector: string) {
  const start = css.indexOf(`${selector} {`);
  return start < 0 ? "" : css.slice(start, css.indexOf("}", start));
}

describe("a disabled primary Button in the admin theme", () => {
  it("gets the disabled styling, from tokens the admin theme leaves neutral", () => {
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

    // jsdom has no Tailwind: assert on the stylesheet that the admin scope does not repaint them
    // copper (the regression: a disabled primary looked enabled), nor flatten every disabled cursor.
    const admin = ruleBody('[data-theme="admin"]');
    expect(admin).not.toMatch(/action-disabled/);
    expect(css).not.toMatch(/\[data-theme="admin"\] button:disabled/);
    expect(ruleBody("@theme static")).toMatch(/--color-action-disabled: rgb\(255 255 255/);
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
    expect(btn.className).toContain("bg-action");
    expect(btn.className).toContain("data-pending:hover:bg-action");
  });
});
