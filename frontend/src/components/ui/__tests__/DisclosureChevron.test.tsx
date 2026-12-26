import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";

import DisclosureChevron from "@/components/ui/DisclosureChevron";
import JobHeader from "@/pages/admin/job/components/JobHeader";

const turned = (el: Element | null) => el?.getAttribute("class")?.split(/\s+/).includes("rotate-180") ?? false;

describe("DisclosureChevron", () => {
  it("points down while closed and turns over while open", () => {
    const { container, rerender } = render(<DisclosureChevron open={false} />);
    const svg = container.querySelector("svg");
    expect(svg).toHaveAttribute("aria-hidden", "true");
    expect(turned(svg)).toBe(false);
    rerender(<DisclosureChevron open />);
    expect(turned(container.querySelector("svg"))).toBe(true);
  });

  it("turns on the calm transform transition, instant under reduced motion", () => {
    const cls = render(<DisclosureChevron open={false} />).container.querySelector("svg")?.getAttribute("class") ?? "";
    expect(cls).toContain("transition-transform");
    expect(cls).toContain("ease-calm");
    expect(cls).toContain("motion-reduce:transition-none");
  });
});

describe("the job switcher's arrow", () => {
  it("follows the title button's aria-expanded", () => {
    render(
      <MemoryRouter>
        <JobHeader jobId={1} title="מנהל מתקנים" company="חברה" location="תל אביב" jobs={[]} onEdit={() => {}} onContact={() => {}} canEmail />
      </MemoryRouter>,
    );
    const trigger = screen.getByRole("button", { expanded: false, name: /מנהל מתקנים/ });
    const arrow = () => trigger.querySelector("svg");
    expect(turned(arrow())).toBe(false);
    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    expect(turned(arrow())).toBe(true);
    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(turned(arrow())).toBe(false);
  });
});
