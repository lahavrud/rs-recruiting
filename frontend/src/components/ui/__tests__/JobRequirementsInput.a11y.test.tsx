import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import "@/i18n";
import JobRequirementsInput from "@/components/ui/JobRequirementsInput";

describe("JobRequirementsInput list", () => {
  it("keeps each sortable row a list item, so the list holds only items (axe list)", () => {
    render(
      <JobRequirementsInput
        value={[
          { text: "רישיון נהיגה", required: true },
          { text: "ניסיון בניהול", required: false },
        ]}
        onChange={vi.fn()}
      />,
    );
    const list = screen.getByRole("list");
    const items = within(list).getAllByRole("listitem");
    expect(items).toHaveLength(2);
    // dnd-kit's own role=button would put the remove button inside a button.
    for (const item of items) expect(item).not.toHaveAttribute("role", "button");
    // Still reachable from the keyboard for dnd-kit's keyboard sorting.
    expect(items[0]).toHaveAttribute("tabindex", "0");
  });
});
