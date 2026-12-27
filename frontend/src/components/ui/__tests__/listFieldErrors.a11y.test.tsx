import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import "@/i18n";
import JobRequirementsInput from "@/components/ui/JobRequirementsInput";
import SalaryRangeField from "@/components/ui/SalaryRangeField";
import i18n from "@/i18n";

const t = (key: string) => i18n.t(key);

// The salary slider measures itself; jsdom has no ResizeObserver.
vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
);

describe("hand-built fields read their error", () => {
  it("every salary bound, in both layouts, is invalid and described by the one error", () => {
    render(<SalaryRangeField min={10000} max={8000} onChange={vi.fn()} error="שדה חובה" />);
    const bounds = [
      ...screen.getAllByRole("textbox", { name: t("common:salaryMin") }),
      ...screen.getAllByRole("textbox", { name: t("common:salaryMax") }),
    ];
    // Phone inputs and desktop bubbles: two of each.
    expect(bounds).toHaveLength(4);
    for (const input of bounds) {
      expect(input).toBeInvalid();
      expect(input).toHaveAccessibleDescription("שדה חובה");
    }
  });

  it("the requirements' add button, which a refused save focuses, reads the count error", () => {
    render(
      <JobRequirementsInput
        value={[{ text: "רישיון נהיגה", required: true }]}
        onChange={vi.fn()}
        error="יש להזין לפחות 3 דרישות"
      />,
    );
    const add = screen.getByRole("button", { name: t("common:addRequirement") });
    expect(add).toHaveAttribute("data-error-focus");
    expect(add).toHaveAccessibleDescription("יש להזין לפחות 3 דרישות");
  });

  it("links nothing when there is no error", () => {
    render(<SalaryRangeField min={8000} max={10000} onChange={vi.fn()} />);
    for (const input of screen.getAllByRole("textbox")) {
      expect(input).not.toHaveAttribute("aria-describedby");
      expect(input).not.toHaveAttribute("aria-invalid");
    }
  });
});
