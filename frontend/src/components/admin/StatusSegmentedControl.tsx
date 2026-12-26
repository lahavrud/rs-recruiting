import { pressGive } from "@/components/ui/interaction";

export interface StatusSegmentConfig {
  sliderCls: string;
  activeCls: string;
  dotCls: string;
}

interface StatusSegmentedControlProps<T extends string> {
  statuses: T[];
  value: T;
  onChange: (s: T) => void;
  config: Record<string, StatusSegmentConfig>;
  labelFor: (s: T) => string;
  ariaLabel: string;
}

/**
 * Status as a segmented control. The selected option carries its own filled pill and dot, so
 * selection reads without colour. Shared by Jobs' `StatusPills` and the Applications record header.
 *
 * The options wrap onto a second row when the space runs out, each label kept on one line: a
 * single fixed row clipped the last option at 400px once a label ran long ("הועברה לחברה"). Each
 * option is as wide as its label, then rows share out the spare width, so the pill sits inside
 * the option rather than sliding across equal slots. The dot is always laid out (hidden when not
 * selected) so picking an option never changes widths and re-wraps the rows.
 */
export default function StatusSegmentedControl<T extends string>({
  statuses,
  value,
  onChange,
  config,
  labelFor,
  ariaLabel,
}: StatusSegmentedControlProps<T>) {
  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className="mt-1 flex flex-wrap gap-[3px] rounded-lg border border-line bg-surface-sunken p-[3px]"
    >
      {statuses.map((s) => {
        const isActive = value === s;
        const c = config[s];
        return (
          <button
            key={s}
            type="button"
            role="radio"
            aria-checked={isActive}
            onClick={() => onChange(s)}
            className={`relative flex flex-auto items-center justify-center rounded-md px-2 py-[5px] text-small font-medium whitespace-nowrap ${pressGive} ${
              isActive ? c.activeCls : "text-fg-muted hover:text-fg"
            }`}
          >
            <span
              aria-hidden="true"
              className={`pointer-events-none absolute inset-0 rounded-md border transition-opacity duration-200 ${c.sliderCls} ${
                isActive ? "opacity-100" : "opacity-0"
              }`}
            />
            <span className="relative flex items-center gap-2">
              <span
                aria-hidden="true"
                className={`size-1.5 shrink-0 rounded-full transition-[opacity,transform] duration-200 ${c.dotCls} ${
                  isActive ? "scale-100 opacity-100" : "scale-0 opacity-0"
                }`}
              />
              {labelFor(s)}
            </span>
          </button>
        );
      })}
    </div>
  );
}
