import { cx } from "@/design/cx";

import { ICON_STROKE, REGISTRY, type IconEntry, type IconName } from "./registry";

export type IconSize = "sm" | "md" | "lg";

const PX: Record<IconSize, number> = { sm: 16, md: 20, lg: 24 };

interface IconProps {
  name: IconName;
  /** 16, 20 or 24 px. */
  size?: IconSize;
  /** Gives the icon a name (`role="img"`). Without one it is decoration, hidden from assistive tech. */
  label?: string;
  className?: string;
}

/**
 * The app's one icon family (lucide, plus our brand glyphs), by role name. Colour comes from
 * `currentColor`; a glyph that shows direction flips in RTL (see the registry).
 */
export default function Icon({ name, size = "md", label, className }: IconProps) {
  const entry: IconEntry = REGISTRY[name];
  const Glyph = entry.glyph;
  const px = PX[size];
  return (
    <Glyph
      size={px}
      strokeWidth={ICON_STROKE}
      className={cx("shrink-0", entry.mirror && "rtl:-scale-x-100", className)}
      {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
    />
  );
}
