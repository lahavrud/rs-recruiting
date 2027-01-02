interface Props {
  name: string;
  /**
   * `raised`: on a raised surface or a row that takes the hover wash (a popover's rows), where
   * `copper` falls under 4.5:1 (3.96 on an admin row under the wash) and `copper-light` holds.
   */
  surface?: "base" | "raised";
  className?: string;
}

export default function CompanyName({ name, surface = "base", className }: Props) {
  const color = surface === "raised" ? "text-copper-light" : "text-copper";
  return (
    <span className={`font-medium ${color} ${className ?? ""}`.trim()}>
      {name}
    </span>
  );
}
