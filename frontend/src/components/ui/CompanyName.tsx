interface Props {
  name: string;
  /**
   * `raised`: on a raised surface or a row that takes the hover wash (a popover's rows), where
   * `copper` falls under 4.5:1 (3.96 on an admin row under the wash) and `copper-light` holds.
   */
  surface?: "base" | "raised";
  /** Inside a heading (the company page's title): the name takes the heading's weight, not `font-medium`. */
  inheritWeight?: boolean;
  className?: string;
}

export default function CompanyName({ name, surface = "base", inheritWeight = false, className }: Props) {
  const color = surface === "raised" ? "text-copper-light" : "text-copper";
  return (
    // dir="auto": the name is its own direction, isolated from the Hebrew around it, so a Latin name
    // ("Acme Facilities Co.") keeps its period at its end instead of beside the ", תל אביב" after it.
    <span dir="auto" className={`${inheritWeight ? "" : "font-medium "}${color} ${className ?? ""}`.trim()}>
      {name}
    </span>
  );
}
