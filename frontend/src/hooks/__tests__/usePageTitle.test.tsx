import { useState } from "react";

import { act, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { usePageTitle } from "@/hooks/usePageTitle";

function Page({ title, withHeading = true }: { title: string; withHeading?: boolean }) {
  usePageTitle(title);
  return (
    <div>
      {withHeading && <h1 data-page-heading>עמוד</h1>}
      <input aria-label="שדה" />
    </div>
  );
}

describe("usePageTitle", () => {
  it("titles the tab and focuses the heading when the page is reached", () => {
    render(<Page title="משרות" />);
    expect(document.title).toBe("משרות — RS Recruiting");
    expect(screen.getByRole("heading", { level: 1 })).toHaveFocus();
  });

  it("does not move focus when the title changes on the same heading", () => {
    const { rerender } = render(<Page title="משרה" />);
    const input = screen.getByLabelText("שדה");
    act(() => input.focus());
    rerender(<Page title="משרה אחרת" />);
    expect(document.title).toBe("משרה אחרת — RS Recruiting");
    expect(input).toHaveFocus();
  });

  it("focuses a heading that mounts later (a record that loads)", () => {
    function Loading() {
      const [loaded, setLoaded] = useState(false);
      usePageTitle(loaded ? "רשומה" : "רשימה");
      return (
        <div>
          <button onClick={() => setLoaded(true)}>טען</button>
          {loaded && <h1 data-page-heading>רשומה</h1>}
        </div>
      );
    }
    render(<Loading />);
    act(() => screen.getByRole("button", { name: "טען" }).click());
    expect(screen.getByRole("heading", { level: 1 })).toHaveFocus();
  });
});
