import { useId, type ReactNode } from "react";

import { cx } from "@/design/cx";
import { interactive } from "@/design/interactive";

interface OptionRowProps {
  /** `radio`: one of a group sharing `name`. `checkbox`: on or off on its own. */
  type: "radio" | "checkbox";
  name?: string;
  value?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: ReactNode;
  /** A sentence under the label (what the choice does), read as the control's description. */
  hint?: ReactNode;
  className?: string;
}

/**
 * A choice as a whole row: a native radio or checkbox with its label (and a note under it), the
 * row the click target, at least the control height, square corners, the chosen row marked by a
 * stronger border and a resting wash. Native inputs, so a radio group keeps its arrow keys and a
 * checkbox its Space, with no ARIA of their own. Not a pill or a segmented control.
 */
export default function OptionRow({
  type,
  name,
  value,
  checked,
  onChange,
  label,
  hint,
  className,
}: OptionRowProps) {
  const labelId = useId();
  const hintId = useId();
  return (
    <label
      className={cx(
        "flex min-h-control gap-3 rounded-control border px-3",
        // With a note the control sits by the label's first line; alone, the row is one control tall.
        hint ? "items-start py-3" : "items-center py-2",
        interactive.row,
        checked ? "border-line-strong bg-wash-subtle" : "border-line",
        className,
      )}
    >
      <input
        type={type}
        name={name}
        value={value}
        checked={checked}
        // Named by the label alone; the note is its description, not part of its name.
        aria-labelledby={labelId}
        aria-describedby={hint ? hintId : undefined}
        onChange={(e) => onChange(e.target.checked)}
        className={cx("size-4 shrink-0 accent-(--color-action)", hint ? "mt-1" : null)}
      />
      <span className="grid gap-0.5">
        <span id={labelId} className="text-body text-fg">
          {label}
        </span>
        {hint && (
          <span id={hintId} className="text-small text-fg-muted">
            {hint}
          </span>
        )}
      </span>
    </label>
  );
}
