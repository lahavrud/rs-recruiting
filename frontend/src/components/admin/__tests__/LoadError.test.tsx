import { useState } from "react";

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import "@/i18n";
import LoadError from "@/components/admin/patterns/LoadError";

/** A few frames: long enough for the focus watch to have acted, if it was going to. */
const A_FEW_FRAMES_MS = 50;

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

  it("inline, puts the retry beside the sentence as a link", () => {
    render(<LoadError variant="inline" message="לא הצלחנו לטעון את ההערות." onRetry={vi.fn()} />);
    const alert = screen.getByRole("alert");
    expect(alert).toHaveClass("flex");
    expect(screen.getByRole("button", { name: "נסו שוב" })).toBeInTheDocument();
  });
});

describe("LoadError, after a retry that worked", () => {
  // jsdom lays nothing out, so every element would read as hidden.
  const rects = vi.spyOn(Element.prototype, "getClientRects");
  beforeEach(() => {
    rects.mockReturnValue([new DOMRect(0, 0, 10, 10)] as unknown as DOMRectList);
  });
  afterEach(() => rects.mockReset());

  function Section({ failing }: { failing: boolean }) {
    const [ok, setOk] = useState(!failing);
    return (
      <section aria-labelledby="h">
        <h2 id="h">היסטוריה</h2>
        {ok ? <p>נטען</p> : <LoadError variant="inline" message="לא הצלחנו לטעון את ההיסטוריה." onRetry={() => setOk(true)} />}
      </section>
    );
  }

  it("moves focus to the reloaded region's heading instead of <body>", async () => {
    render(<Section failing />);
    const retry = screen.getByRole("button", { name: "נסו שוב" });
    retry.focus();
    fireEvent.click(retry);
    const heading = screen.getByRole("heading", { name: "היסטוריה" });
    await waitFor(() => expect(heading).toHaveFocus());
    expect(heading).toHaveAttribute("tabindex", "-1");
  });

  it("takes focus back from the region itself (a dialog's focus trap) to its first control", async () => {
    function Dialog() {
      const [ok, setOk] = useState(false);
      return (
        <div role="dialog" aria-label="חיפוש" tabIndex={-1} data-testid="dlg">
          <input aria-label="חיפוש מועמד" />
          {ok ? <p>נטען</p> : <LoadError variant="inline" message="לא הצלחנו לטעון את התוצאות." onRetry={() => setOk(true)} />}
        </div>
      );
    }
    render(<Dialog />);
    fireEvent.click(screen.getByRole("button", { name: "נסו שוב" }));
    screen.getByTestId("dlg").focus();
    await waitFor(() => expect(screen.getByRole("textbox", { name: "חיפוש מועמד" })).toHaveFocus());
  });

  it("uses the nearest data-load-region, not the whole section", async () => {
    function Record() {
      const [ok, setOk] = useState(false);
      return (
        <section aria-label="רשומה">
          <button type="button">הוספת הערה</button>
          <div data-load-region>
            <button type="button">הסתרת ההיסטוריה</button>
            {ok ? <p>נטען</p> : <LoadError variant="inline" message="לא הצלחנו לטעון את ההיסטוריה." onRetry={() => setOk(true)} />}
          </div>
        </section>
      );
    }
    render(<Record />);
    fireEvent.click(screen.getByRole("button", { name: "נסו שוב" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "הסתרת ההיסטוריה" })).toHaveFocus());
  });

  it("moves focus without scrolling, so a page the user scrolled stays put", async () => {
    const focus = vi.spyOn(HTMLElement.prototype, "focus");
    try {
      render(<Section failing />);
      fireEvent.click(screen.getByRole("button", { name: "נסו שוב" }));
      const heading = screen.getByRole("heading", { name: "היסטוריה" });
      await waitFor(() => expect(heading).toHaveFocus());
      const onHeading = focus.mock.contexts.flatMap((el, i) => (el === heading ? [focus.mock.calls[i]] : []));
      expect(onHeading).not.toHaveLength(0);
      expect(onHeading.every(([options]) => options?.preventScroll === true)).toBe(true);
    } finally {
      focus.mockRestore();
    }
  });

  it("stops watching at the first press anywhere, so a click outside the region keeps focus where it went", async () => {
    function Page() {
      const [state, setState] = useState<"failed" | "skeleton" | "loaded">("failed");
      return (
        <>
          <nav aria-label="ניווט">
            <p>רקע הסרגל</p>
          </nav>
          <section aria-labelledby="h">
            {state === "loaded" && <h2 id="h">היסטוריה</h2>}
            {state === "failed" && (
              <LoadError message="לא הצלחנו לטעון את ההיסטוריה." onRetry={() => setState("skeleton")} />
            )}
            <button type="button" hidden={state !== "skeleton"} onClick={() => setState("loaded")}>
              סיום הטעינה
            </button>
          </section>
        </>
      );
    }
    render(<Page />);
    fireEvent.click(screen.getByRole("button", { name: "נסו שוב" }));
    // A click on the sidebar's empty area: nothing focusable there, so focus stays on <body>.
    fireEvent.pointerDown(screen.getByText("רקע הסרגל"));
    expect(document.body).toHaveFocus();
    await new Promise((r) => setTimeout(r, A_FEW_FRAMES_MS));
    // The content arrives later: the watch has stopped, so it doesn't take focus back to it.
    fireEvent.click(screen.getByRole("button", { name: "סיום הטעינה", hidden: true }));
    await screen.findByRole("heading", { name: "היסטוריה" });
    await new Promise((r) => setTimeout(r, A_FEW_FRAMES_MS));
    expect(document.body).toHaveFocus();
  });

  it("leaves focus alone when something else already took it", async () => {
    render(
      <>
        <input aria-label="שדה" />
        <Section failing />
      </>,
    );
    fireEvent.click(screen.getByRole("button", { name: "נסו שוב" }));
    const field = screen.getByRole("textbox", { name: "שדה" });
    field.focus();
    await new Promise((r) => setTimeout(r, A_FEW_FRAMES_MS));
    expect(field).toHaveFocus();
  });
});
