import type { ReactNode } from "react";

interface SettingsRowProps {
  label: string;
  /** Muted note under the label. */
  hint?: string;
  /** The id of the control, when it is a form field. */
  htmlFor?: string;
  /** Shown under the control; the control points at `${htmlFor}-error` with aria-describedby. */
  error?: string;
  children: ReactNode;
}

/** One setting: the label (and a note) on one side, the control or value on the other; stacked on a phone. */
export default function SettingsRow({ label, hint, htmlFor, error, children }: SettingsRowProps) {
  return (
    <div className="grid gap-2 py-4 sm:grid-cols-[minmax(0,13rem)_minmax(0,1fr)] sm:gap-8">
      <div className="min-w-0">
        {htmlFor ? (
          <label htmlFor={htmlFor} className="text-(length:--text-small) font-medium text-fg">
            {label}
          </label>
        ) : (
          <p className="text-(length:--text-small) font-medium text-fg">{label}</p>
        )}
      </div>
      <div className="min-w-0">
        {children}
        {/* Under the control, where it has the column's width: in the label column a sentence wrapped to three lines. */}
        {hint && <p className="mt-1.5 text-(length:--text-small) text-fg-muted">{hint}</p>}
        {error && (
          <p id={htmlFor ? `${htmlFor}-error` : undefined} className="mt-1.5 text-(length:--text-small) text-destructive">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}
