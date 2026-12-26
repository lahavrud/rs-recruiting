import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import "@/i18n";
import ListStateSwitch from "@/components/admin/ListStateSwitch";

function renderSwitch(props: { isEmpty: boolean; emptyHint?: string }) {
  return render(
    <ListStateSwitch
      isLoading={false}
      loading={<p>loading</p>}
      error={null}
      onRetry={() => {}}
      errorMessage="error"
      hasQuery
      emptyEyebrow="eyebrow"
      emptyHeadline="headline"
      noResultsMessage="nothing matches"
      emptyAction={<button type="button">show deleted</button>}
      {...props}
    >
      <p>rows</p>
    </ListStateSwitch>,
  );
}

describe("ListStateSwitch emptyHint", () => {
  it("replaces the no-results message and its action", () => {
    renderSwitch({ isEmpty: true, emptyHint: "type at least 4 digits" });
    expect(screen.getByText("type at least 4 digits")).toBeDefined();
    expect(screen.queryByText("nothing matches")).toBeNull();
    expect(screen.queryByRole("button", { name: "show deleted" })).toBeNull();
  });

  it("doesn't hide rows that did come back", () => {
    renderSwitch({ isEmpty: false, emptyHint: "type at least 4 digits" });
    expect(screen.getByText("rows")).toBeDefined();
    expect(screen.queryByText("type at least 4 digits")).toBeNull();
  });

  it("without a hint, keeps no-results and its action", () => {
    renderSwitch({ isEmpty: true });
    expect(screen.getByText("nothing matches")).toBeDefined();
    expect(screen.getByRole("button", { name: "show deleted" })).toBeDefined();
  });
});
