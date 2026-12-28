import type { ReactNode } from "react";

import Icon from "@/components/ui/Icon";
import { buttonClass } from "@/components/ui/interaction";

/**
 * An on/off filter as a 40px button: `aria-pressed` says whether it is on, a check shows it,
 * and its visible text is its name. Not a pill: same square corners and height as the other
 * controls on the toolbar.
 */
export default function ToggleButton({
  pressed,
  onPressedChange,
  children,
}: {
  pressed: boolean;
  onPressedChange: (pressed: boolean) => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={() => onPressedChange(!pressed)}
      className={`${buttonClass({ variant: "outline", size: "control-sm" })} gap-2 ${pressed ? "bg-wash-selected" : ""}`}
    >
      {pressed && <Icon name="check" size="sm" />}
      {children}
    </button>
  );
}
