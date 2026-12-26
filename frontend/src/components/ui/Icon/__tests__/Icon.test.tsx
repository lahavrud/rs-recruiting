import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import Icon from "@/components/ui/Icon";
import { REGISTRY, type IconName } from "@/components/ui/Icon/registry";

const NAMES = Object.keys(REGISTRY) as IconName[];

function svgOf(name: IconName, label?: string) {
  const { container } = render(<Icon name={name} label={label} />);
  const svg = container.querySelector("svg");
  expect(svg).not.toBeNull();
  return svg as SVGSVGElement;
}

describe("Icon", () => {
  it.each(NAMES)("%s renders a 24-grid glyph with the 1.5 stroke", (name) => {
    const svg = svgOf(name);
    expect(svg.getAttribute("viewBox")).toBe("0 0 24 24");
    expect(svg.getAttribute("stroke-width")).toBe("1.5");
    expect(svg.children.length).toBeGreaterThan(0);
  });

  it.each(NAMES)("%s flips in RTL only if it shows direction", (name) => {
    const flips = svgOf(name).classList.contains("rtl:-scale-x-100");
    expect(flips).toBe("mirror" in REGISTRY[name]);
  });

  it("mirrors arrows and side chevrons, never objects, brands or the spinner", () => {
    for (const n of ["back", "forward", "chevron-start", "chevron-end", "undo", "send", "logout", "external"] as const) {
      expect("mirror" in REGISTRY[n]).toBe(true);
    }
    for (const n of ["phone", "whatsapp", "linkedin", "spinner", "clock", "more", "chevron-down", "check", "close"] as const) {
      expect("mirror" in REGISTRY[n]).toBe(false);
    }
  });

  it("is decoration without a label", () => {
    const svg = svgOf("phone");
    expect(svg.getAttribute("aria-hidden")).toBe("true");
    expect(svg.getAttribute("role")).toBeNull();
  });

  it("is a named image with a label", () => {
    const { getByRole } = render(<Icon name="phone" label="טלפון" />);
    const img = getByRole("img", { name: "טלפון" });
    expect(img.getAttribute("aria-hidden")).toBeNull();
  });

  it.each([
    ["sm", "16"],
    ["md", "20"],
    ["lg", "24"],
  ] as const)("size %s is %spx", (size, px) => {
    const { container } = render(<Icon name="mail" size={size} />);
    expect(container.querySelector("svg")?.getAttribute("width")).toBe(px);
  });
});
