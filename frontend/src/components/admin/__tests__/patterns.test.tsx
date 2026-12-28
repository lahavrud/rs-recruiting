import { useState } from "react";

import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import "@/i18n";
import ChoiceMenu from "@/components/admin/patterns/ChoiceMenu";
import SearchField from "@/components/admin/patterns/SearchField";
import ToggleButton from "@/components/admin/patterns/ToggleButton";

const CHOICES = [
  { value: "a", label: "הפעילים קודם" },
  { value: "b", label: "שם (א-ת)" },
];

describe("ChoiceMenu", () => {
  it("names the trigger with its label and the current choice (WCAG 2.5.3, value announced)", () => {
    render(<ChoiceMenu label="מיון" value="b" choices={CHOICES} onChange={vi.fn()} />);
    const trigger = screen.getByRole("button", { name: /מיון/ });
    expect(trigger).toHaveAccessibleName("מיון: שם (א-ת)");
  });

  it("opens from the keyboard, announces the checked option, and picks with Enter", async () => {
    const onChange = vi.fn();
    render(<ChoiceMenu label="מיון" value="b" choices={CHOICES} onChange={onChange} />);
    fireEvent.keyDown(screen.getByRole("button", { name: /מיון/ }), { key: "Enter" });
    const checked = await screen.findByRole("menuitemradio", { name: "שם (א-ת)" });
    expect(checked).toHaveAttribute("aria-checked", "true");
    const other = screen.getByRole("menuitemradio", { name: "הפעילים קודם" });
    expect(other).toHaveAttribute("aria-checked", "false");
    other.focus();
    fireEvent.keyDown(other, { key: "Enter" });
    expect(onChange).toHaveBeenCalledWith("a");
  });

  it("is a 40px control", () => {
    render(<ChoiceMenu label="מיון" value="a" choices={CHOICES} onChange={vi.fn()} />);
    expect(screen.getByRole("button", { name: /מיון/ }).className).toContain("h-control-sm");
  });
});

describe("SearchField", () => {
  function Harness() {
    const [value, setValue] = useState("");
    return <SearchField value={value} onChange={setValue} label="חיפוש מועמד" />;
  }

  it("is a labelled 40px search box with a clear button that returns focus to it", () => {
    render(<Harness />);
    const input = screen.getByRole("searchbox", { name: "חיפוש מועמד" });
    expect(input.className).toContain("h-control-sm");
    expect(screen.queryByRole("button", { name: "ניקוי" })).toBeNull();
    fireEvent.change(input, { target: { value: "אחזקה" } });
    expect(input).toHaveAttribute("dir", "auto");
    fireEvent.click(screen.getByRole("button", { name: "ניקוי" }));
    expect(input).toHaveValue("");
    expect(input).toHaveFocus();
  });

  it("keeps the magnifier's room on the physical right however the typed text runs", () => {
    render(<Harness />);
    const input = screen.getByRole("searchbox");
    fireEvent.change(input, { target: { value: "dana" } });
    expect(input.className).toContain("pr-10");
    expect(input.className).not.toContain("ps-10");
  });

  it("shows a visible focus ring, not a glow", () => {
    render(<Harness />);
    const cls = screen.getByRole("searchbox").className;
    expect(cls).toContain("focus-visible:outline-2");
    expect(cls).not.toContain("copper");
  });
});

describe("ToggleButton", () => {
  it("says whether it is on and toggles", () => {
    const onChange = vi.fn();
    render(
      <ToggleButton pressed onPressedChange={onChange}>
        יש קורות חיים
      </ToggleButton>,
    );
    const button = screen.getByRole("button", { name: "יש קורות חיים" });
    expect(button).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(button);
    expect(onChange).toHaveBeenCalledWith(false);
  });
});
