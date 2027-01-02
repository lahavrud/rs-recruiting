import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import Tooltip from "@/components/ui/Tooltip";

function Control({ side, align }: { side?: "bottom" | "end"; align?: "start" | "end" }) {
  return (
    <button type="button" aria-label="הגדלה" className="group relative">
      +
      <Tooltip label="הגדלה" side={side} align={align} />
    </button>
  );
}

describe("Tooltip", () => {
  it("is decoration: the control keeps its own name, and the tip is hidden from assistive tech", () => {
    render(<Control />);
    const button = screen.getByRole("button", { name: "הגדלה" });
    const tip = button.querySelector("span") as HTMLElement;
    expect(tip).toHaveAttribute("aria-hidden", "true");
    expect(tip).toHaveTextContent("הגדלה");
    expect(button).not.toHaveAttribute("title");
  });

  it("shows on hover, keyboard focus, press, and focus on a touch screen", () => {
    render(<Control />);
    const tip = screen.getByRole("button").querySelector("span") as HTMLElement;
    expect(tip).toHaveClass(
      "opacity-0",
      "group-hover:opacity-100",
      "group-focus-visible:opacity-100",
      "group-active:opacity-100",
      "pointer-coarse:group-focus:opacity-100",
    );
  });

  it("with touchFocus off, shows on a touch screen only while pressed, not left after the tap", () => {
    render(
      <button type="button" aria-label="הגדלה" className="group relative">
        +
        <Tooltip label="הגדלה" touchFocus={false} />
      </button>,
    );
    const tip = screen.getByRole("button").querySelector("span") as HTMLElement;
    expect(tip).toHaveClass("group-active:opacity-100", "group-focus-visible:opacity-100");
    expect(tip).not.toHaveClass("pointer-coarse:group-focus:opacity-100");
  });

  it("opens under the control, pinned to an edge when asked, or beside it on its end side", () => {
    const { rerender } = render(<Control align="end" />);
    const tip = () => screen.getByRole("button").querySelector("span") as HTMLElement;
    expect(tip()).toHaveClass("top-full", "end-0");
    rerender(<Control side="end" align="end" />);
    // Beside the control, alignment to an edge means nothing.
    expect(tip()).toHaveClass("start-full", "top-1/2");
    expect(tip()).not.toHaveClass("end-0");
  });
});
