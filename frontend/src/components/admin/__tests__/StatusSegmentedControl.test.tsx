import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import StatusSegmentedControl, {
  type StatusSegmentConfig,
} from "@/components/admin/StatusSegmentedControl";

const STATUSES = ["NEW", "CONTACT", "HIRED"] as const;
type S = (typeof STATUSES)[number];

const cfg: StatusSegmentConfig = { sliderCls: "", activeCls: "", dotCls: "" };
const CONFIG = { NEW: cfg, CONTACT: cfg, HIRED: cfg };
const LABELS: Record<S, string> = { NEW: "חדשה", CONTACT: "לשיחה", HIRED: "גיוס" };

function renderControl(value: S, onChange = vi.fn()) {
  render(
    <StatusSegmentedControl<S>
      statuses={[...STATUSES]}
      value={value}
      onChange={onChange}
      config={CONFIG}
      labelFor={(s) => LABELS[s]}
      ariaLabel="סטטוס"
    />,
  );
  return onChange;
}

describe("StatusSegmentedControl", () => {
  it("is one labelled radiogroup with every option and exactly one checked", () => {
    renderControl("CONTACT");

    expect(screen.getByRole("radiogroup", { name: "סטטוס" })).toBeInTheDocument();
    const radios = screen.getAllByRole("radio");
    expect(radios.map((r) => r.textContent)).toEqual(["חדשה", "לשיחה", "גיוס"]);
    expect(radios.filter((r) => r.getAttribute("aria-checked") === "true")).toHaveLength(1);
    expect(screen.getByRole("radio", { name: "לשיחה" })).toHaveAttribute("aria-checked", "true");
  });

  it("reports the picked option through onChange", () => {
    const onChange = renderControl("NEW");

    fireEvent.click(screen.getByRole("radio", { name: "גיוס" }));

    expect(onChange).toHaveBeenCalledExactlyOnceWith("HIRED");
  });
});
