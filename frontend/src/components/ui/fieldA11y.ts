/**
 * Ids and ARIA props that tie a form control to its error and hint text.
 *
 * The convention is `<control id>-error` and `<control id>-hint`, so a test or
 * a hand-built field can find them without a ref. `Field` applies these by
 * itself; a field built by hand (a checkbox card, a drop zone, a list input)
 * renders `<FieldError id={fieldErrorId(id)} …>` and spreads
 * `fieldErrorProps(id, error)` on its control.
 */

export function fieldErrorId(id: string): string {
  return `${id}-error`;
}

export function fieldHintId(id: string): string {
  return `${id}-hint`;
}

/** Joins `aria-describedby` ids, skipping empty ones; `undefined` when none. */
export function joinDescribedBy(
  ...ids: (string | false | null | undefined)[]
): string | undefined {
  const joined = ids.filter(Boolean).join(" ");
  return joined || undefined;
}

/**
 * `aria-invalid` and `aria-describedby` for a control with an optional error
 * (and, optionally, a hint that is always rendered).
 */
export function fieldErrorProps(
  id: string,
  error: string | null | undefined,
  { hasHint = false }: { hasHint?: boolean } = {},
): { "aria-invalid": boolean | undefined; "aria-describedby": string | undefined } {
  return {
    "aria-invalid": error ? true : undefined,
    "aria-describedby": joinDescribedBy(error && fieldErrorId(id), hasHint && fieldHintId(id)),
  };
}
