import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import EmailFrame from "@/components/ui/EmailFrame";

describe("EmailFrame", () => {
  it("shows the email's own HTML in a frame that runs no scripts", () => {
    const html = "<html><body><p>שלום</p><script>parent.x = 1</script></body></html>";
    render(<EmailFrame html={html} title="המייל" />);
    const frame = screen.getByTitle("המייל");
    expect(frame.tagName).toBe("IFRAME");
    expect(frame).toHaveAttribute("srcdoc", html);
    // Same origin only so the page can read the height; without allow-scripts nothing inside runs.
    expect(frame.getAttribute("sandbox")).toBe("allow-same-origin");
  });

  it("keeps a set height when asked, instead of growing to the email", () => {
    render(<EmailFrame html="<p>x</p>" title="המייל" fixedHeight={420} />);
    const frame = screen.getByTitle("המייל");
    frame.dispatchEvent(new Event("load"));
    expect(frame).toHaveStyle({ height: "420px" });
  });
});
