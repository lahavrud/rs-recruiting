import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import "@/i18n";
import SearchInput from "@/components/ui/SearchInput";

describe("SearchInput", () => {
  it("lets the typed text set its direction, so a +972 number keeps its order", () => {
    render(<SearchInput value="+972 50 123 4567" onChange={() => {}} isClearable />);
    expect(screen.getByRole("searchbox").getAttribute("dir")).toBe("auto");
  });

  it("leaves an empty box's direction to the page, so the placeholder stays right", () => {
    render(<SearchInput value="" onChange={() => {}} />);
    expect(screen.getByRole("searchbox").hasAttribute("dir")).toBe(false);
  });

  it("stays right-aligned whatever the text's direction, so typing a digit doesn't move it", () => {
    render(<SearchInput value="050" onChange={() => {}} />);
    expect(screen.getByRole("searchbox").className).toContain("text-right");
  });
});
