/** A checkbox with its label: the admin filter panels' boolean filter, the candidate's email preference. */
export default function CheckboxField({
  checked,
  onChange,
  label,
  className = "",
  pending = false,
  describedBy,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  className?: string;
  /**
   * A save in flight: announced as busy and unavailable, and changes are ignored until it
   * answers. Never `disabled`, which would drop keyboard focus to <body> (WCAG 2.4.3).
   */
  pending?: boolean;
  /** The id of a hint that explains the choice. */
  describedBy?: string;
}) {
  return (
    <label
      className={`inline-flex items-center gap-2 text-sm text-white/80 ${pending ? "cursor-wait" : "cursor-pointer"} ${className}`}
    >
      <input
        type="checkbox"
        checked={checked}
        aria-disabled={pending || undefined}
        aria-busy={pending || undefined}
        aria-describedby={describedBy}
        onChange={(e) => {
          if (!pending) onChange(e.target.checked);
        }}
        className="size-4 rounded border-white/20 bg-well text-copper focus:ring-copper"
      />
      {label}
    </label>
  );
}
