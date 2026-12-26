// A control a keyboard can reach. A `tabindex="-1"` or `aria-hidden` input is
// skipped: it is a stand-in behind a visible control (the CV drop zone's file
// input), and focusing it would put the user somewhere they cannot see.
const FOCUSABLE =
  "input:not([type='hidden']):not([tabindex='-1']):not([aria-hidden='true']), " +
  "textarea, select, [tabindex]:not([tabindex='-1'])";
const CONTROL = "input, textarea, select, button, [tabindex]";

/** The element to focus for a field key, or null when it isn't rendered. */
function findTarget(key: string): HTMLElement | null {
  const root =
    document.querySelector<HTMLElement>(`[data-field="${key}"]`) ??
    document.getElementById(key);
  if (!root) return null;
  if (root.matches(CONTROL)) return root;
  const marked = root.querySelector<HTMLElement>("[data-error-focus]");
  if (marked) return marked;
  // A field can render a control per layout (the salary inputs exist twice,
  // one set hidden per breakpoint); focusing a display:none one does nothing.
  const controls = [...root.querySelectorAll<HTMLElement>(FOCUSABLE)];
  return controls.find((el) => el.getClientRects().length > 0) ?? controls[0] ?? root;
}

/**
 * After a submit-time validation has populated an `errors` map, scroll to
 * and focus the first invalid field. Each field is found by a wrapper
 * carrying `data-field="<key>"` (`Field` sets it from its `name`, `id` or
 * its control's `name`), or else by an element whose `id` is the key. Inside
 * a wrapper, an element marked `data-error-focus` wins over the first
 * focusable control (for a field whose control is a button, like the CV drop
 * zone). The order list also determines which field is "first" when several
 * are invalid at once.
 *
 * Focus moves to the control, so a screen reader reads its name, "invalid"
 * and its error (`aria-describedby`); a submit that only paints red text far
 * from the button the user pressed says nothing to them.
 *
 * Scheduling on `requestAnimationFrame` lets React commit the new
 * `aria-invalid` / error-text state before we move focus.
 */
export function focusFirstError(
  errors: Record<string, string | null | undefined>,
  fieldOrder: readonly string[],
): void {
  const firstKey = fieldOrder.find((k) => errors[k]);
  if (!firstKey) return;
  requestAnimationFrame(() => {
    const target = findTarget(firstKey);
    if (!target) return;
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: "center", behavior: "smooth" });
  });
}
