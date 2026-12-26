import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import "@/i18n";
import ActiveFilterChip from "@/components/admin/ActiveFilterChip";

describe("ActiveFilterChip value", () => {
  it("isolates the typed value in its own direction", () => {
    const { container } = render(
      <ActiveFilterChip label="חיפוש:" value='"+972 50 123 4567"' valueDir="ltr" onRemove={() => {}} />,
    );
    const bdi = container.querySelector("bdi");
    expect(bdi?.textContent).toBe('"+972 50 123 4567"');
    expect(bdi?.getAttribute("dir")).toBe("ltr");
    expect(screen.getByRole("button").getAttribute("aria-label")).toContain('"+972 50 123 4567"');
  });

  it("renders a plain label with no bdi", () => {
    const { container } = render(<ActiveFilterChip label="מחוקים" onRemove={() => {}} />);
    expect(container.querySelector("bdi")).toBeNull();
  });
});
