import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import SortControl from "@/components/admin/SortControl";

const OPTIONS = [
  { value: "created_at:desc", label: "החדשים קודם" },
  { value: "created_at:asc", label: "הישנים קודם" },
];

describe("SortControl", () => {
  it("keeps the visible choice in the trigger's name (WCAG 2.5.3)", () => {
    render(
      <SortControl value="created_at:asc" onChange={vi.fn()} options={OPTIONS} ariaLabel="מיון" />,
    );
    expect(screen.getByRole("button", { name: "מיון: הישנים קודם" })).toHaveTextContent(
      "הישנים קודם",
    );
  });
});
