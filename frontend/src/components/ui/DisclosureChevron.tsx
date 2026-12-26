import { cx } from "@/design/cx";

import Icon, { type IconSize } from "./Icon";

/**
 * The arrow of a disclosure (a switcher, a dropdown, an expandable row): it points down
 * while closed and turns over while open. Pass the same `open` the trigger reports in
 * `aria-expanded`. The turn is a 200ms `ease-calm` transform; with reduced motion it is
 * instant. Decoration only: the trigger carries the name and the state.
 */
export default function DisclosureChevron({ open, size = "sm", className }: { open: boolean; size?: IconSize; className?: string }) {
  return (
    <Icon
      name="chevron-down"
      size={size}
      className={cx(
        "transition-transform duration-(--duration-base) ease-calm motion-reduce:transition-none",
        open && "rotate-180",
        className,
      )}
    />
  );
}
