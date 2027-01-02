/** A checkbox with its label: the admin filter panels' boolean filter, the candidate's email preference. */
export default function CheckboxField({
  checked,
  onChange,
  label,
  className = "",
  disabled = false,
  describedBy,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  className?: string;
  /** A save in flight: the box can't be changed again until it answers. */
  disabled?: boolean;
  /** The id of a hint that explains the choice. */
  describedBy?: string;
}) {
  return (
    <label
      className={`inline-flex items-center gap-2 text-sm text-white/80 ${disabled ? "cursor-wait" : "cursor-pointer"} ${className}`}
    >
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        aria-describedby={describedBy}
        onChange={(e) => onChange(e.target.checked)}
        className="size-4 rounded border-white/20 bg-well text-copper focus:ring-copper"
      />
      {label}
    </label>
  );
}
