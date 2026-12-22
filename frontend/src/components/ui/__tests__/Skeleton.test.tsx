import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import Skeleton from "@/components/ui/Skeleton";

describe("Skeleton", () => {
  it("is hidden from assistive tech (its region says loading)", () => {
    const { container } = render(<Skeleton className="h-4 w-20" />);
    expect(container.firstElementChild?.getAttribute("aria-hidden")).toBe("true");
  });

  it("pulses only when motion is allowed", () => {
    const { container } = render(<Skeleton />);
    const cls = container.firstElementChild?.className.split(/\s+/) ?? [];
    expect(cls).toContain("motion-safe:animate-pulse");
    expect(cls).not.toContain("animate-pulse");
  });

  it("paints with the skeleton token, or a row's surface", () => {
    const line = render(<Skeleton shape="line" />).container.firstElementChild;
    expect(line?.className).toContain("bg-skeleton");
    const row = render(<Skeleton shape="row" />).container.firstElementChild;
    expect(row?.className).toContain("bg-surface-row");
    expect(row?.className).not.toContain("bg-skeleton");
  });

  it("staggers the pulse when asked", () => {
    const { container } = render(<Skeleton delayMs={120} />);
    expect((container.firstElementChild as HTMLElement).style.animationDelay).toBe("120ms");
  });
});
