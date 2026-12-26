import { render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const { destroy } = vi.hoisted(() => ({ destroy: vi.fn(() => Promise.resolve()) }));
vi.mock("../pdfjsLoader", () => ({
  getDocument: () => ({
    promise: Promise.resolve({ numPages: 1, getPage: () => new Promise(() => undefined) }),
    destroy,
  }),
}));

import PdfSheet from "../components/PdfSheet";

describe("PdfSheet", () => {
  it("destroys the loading task when unmounted before pdf.js has loaded", async () => {
    const { unmount } = render(<PdfSheet blob={new Blob(["%PDF"])} title="cv" onFail={() => undefined} />);
    unmount(); // the admin moved on while the chunk and bytes were still loading
    await new Promise((r) => setTimeout(r, 50));
    expect(destroy).toHaveBeenCalled();
  });

  it("draws the pages left-to-right inside the RTL app", () => {
    // pdf.js draws non-embedded fonts with fillText; on an RTL canvas every glyph shifts one width left.
    const { getByRole } = render(<PdfSheet blob={new Blob(["%PDF"])} title="cv" onFail={() => undefined} />);
    expect(getByRole("document").firstElementChild?.getAttribute("dir")).toBe("ltr");
  });

  it("destroys the task when unmounted after it was created", async () => {
    destroy.mockClear();
    const { unmount } = render(<PdfSheet blob={new Blob(["%PDF"])} title="cv" onFail={() => undefined} />);
    await new Promise((r) => setTimeout(r, 30));
    unmount();
    await new Promise((r) => setTimeout(r, 30));
    expect(destroy).toHaveBeenCalled();
  });
});
