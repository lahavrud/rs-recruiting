import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import RailRow from "@/components/admin/RailRow";

describe("RailRow", () => {
  it("is a button that opens its record, the open one marked aria-current (not aria-selected)", () => {
    const onClick = vi.fn();
    render(
      <>
        <RailRow selected onClick={onClick}>
          <span>דנה כהן</span>
        </RailRow>
        <RailRow onClick={vi.fn()}>
          <span>רוני לוי</span>
        </RailRow>
      </>,
    );
    const open = screen.getByRole("button", { name: "דנה כהן" });
    expect(open).toHaveAttribute("aria-current", "true");
    expect(open).not.toHaveAttribute("aria-selected");
    expect(screen.getByRole("button", { name: "רוני לוי" })).not.toHaveAttribute("aria-current");
    fireEvent.click(open);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("keeps the actions outside the row's button, which can't hold another control", () => {
    const onClick = vi.fn();
    render(
      <RailRow onClick={onClick} actions={<button type="button">פעולות</button>}>
        <span>דנה כהן</span>
      </RailRow>,
    );
    const row = screen.getByRole("button", { name: "דנה כהן" });
    const actions = screen.getByRole("button", { name: "פעולות" });
    expect(row).not.toContainElement(actions);
    fireEvent.click(actions);
    expect(onClick).not.toHaveBeenCalled();
  });
});
