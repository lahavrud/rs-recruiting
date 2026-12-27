const FIELD_CLS =
  "block w-full rounded-control border border-white/10 bg-well px-3 py-2.5 text-sm text-white/85 sm:py-3 sm:text-base " +
  "placeholder:text-placeholder focus:outline-none";

export const INPUT_CLS = `${FIELD_CLS} focus:border-copper/50 focus:ring-1 focus:ring-copper/20`;

export const TEXTAREA_CLS = `${INPUT_CLS} resize-y`;

/**
 * The admin's textarea, on the semantic tokens (the admin theme maps them to its warm values):
 * a quiet neutral focus border, no copper glow (frontend.md, "Look and feel"), reading-size text.
 */
export const ADMIN_TEXTAREA_CLS =
  "block w-full resize-y rounded-control border border-line bg-surface-sunken px-3 py-2.5 text-body text-fg sm:py-3 " +
  "placeholder:text-placeholder focus:border-fg/40 focus:outline-none";

/**
 * The admin's one-line input, on the semantic tokens: the control height, reading-size text and
 * the theme's quiet focus border (`--input-*`, no copper glow). Pair it with `<Field>`.
 */
export const ADMIN_INPUT_CLS =
  "block h-control w-full rounded-control border border-(--input-border) bg-surface-sunken px-3 text-(length:--text-body) text-fg " +
  "placeholder:text-placeholder focus:border-(--input-focus-border) focus:outline-none aria-invalid:border-destructive";

export const SELECT_CLS = INPUT_CLS;

/** Base danger-alert box; combine with a padding utility at the call site. */
export const errorAlertBaseCls = "rounded-lg border border-danger/20 bg-danger/10 text-sm text-danger";

export const errorAlertCls = `${errorAlertBaseCls} p-3`;

/** Warning box: something needs the user's attention, but nothing failed. */
export const warningAlertCls =
  "rounded-lg border border-warning/30 bg-warning/10 p-3 text-sm text-warning";

// Larger padding variant used by full-page error states (vs. inline form alerts).
export const errorAlertClsLg = `${errorAlertBaseCls} p-6`;

// Ghost variants: content-like at rest, reveal as inputs on hover/focus.
// Use -mx-1.5 + px-1.5 so the field aligns flush with surrounding text.
export const ghostInputCls =
  "-mx-1.5 block w-full rounded-md border border-transparent bg-transparent px-1.5 py-1 " +
  "text-sm text-white/80 placeholder:text-placeholder outline-none transition " +
  "hover:border-white/10 hover:bg-white/3 focus:border-copper/30 focus:bg-white/4";
