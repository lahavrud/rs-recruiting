import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import SplitPaneLayout from "../SplitPaneLayout";

function renderLayout(recordPresent: boolean) {
  return render(
    <SplitPaneLayout
      rail={<button type="button">row</button>}
      record={<button type="button">record</button>}
      recordPresent={recordPresent}
      showListLabel="show"
      hideListLabel="hide"
    />,
  );
}

describe("SplitPaneLayout", () => {
  it("makes a collapsed rail inert, so its buttons are no invisible Tab stops", () => {
    renderLayout(true);
    // `inert` removes the subtree from the Tab order and the accessibility tree.
    expect(screen.getByText("row").closest("[inert]")).not.toBeNull();
    // The toggle and the record sit outside it.
    expect(screen.getByRole("button", { name: "show" }).closest("[inert]")).toBeNull();
    expect(screen.getByText("record").closest("[inert]")).toBeNull();
  });

  it("makes the rail reachable again when it is expanded, and keeps focus on the toggle", () => {
    renderLayout(true);
    const toggle = screen.getByRole("button", { name: "show" });
    toggle.focus();
    fireEvent.click(toggle);
    expect(screen.getByRole("button", { name: "hide" })).toHaveFocus();
    expect(screen.getByText("row").closest("[inert]")).toBeNull();
  });

  it("expands again when the record is cleared", () => {
    const { rerender } = renderLayout(true);
    rerender(
      <SplitPaneLayout rail={<button type="button">row</button>} record={null} recordPresent={false} showListLabel="show" hideListLabel="hide" />,
    );
    expect(screen.getByText("row").closest("[inert]")).toBeNull();
  });
});
