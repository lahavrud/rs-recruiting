import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import "@/i18n";
import LoadError from "@/components/admin/patterns/LoadError";

describe("LoadError", () => {
  it("says what didn't load and offers the admin's one retry label", () => {
    const onRetry = vi.fn();
    render(<LoadError message="לא הצלחנו לטעון את החברות." onRetry={onRetry} />);
    expect(screen.getByRole("alert")).toHaveTextContent("לא הצלחנו לטעון את החברות.");
    fireEvent.click(screen.getByRole("button", { name: "נסו שוב" }));
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it("is only the sentence when there is nothing to retry", () => {
    render(<LoadError message="לא הצלחנו לטעון את ההזמנות." />);
    expect(screen.queryByRole("button")).toBeNull();
  });
});
