export type ButtonVariant =
  | "primary"
  | "ghost"
  | "ghost-dim"
  | "ghost-danger"
  | "danger"
  | "success"
  | "quiet"
  | "outline"
  | "link"
  | "confirmed";
/** `control` and `control-sm` are the two control heights (46px, 40px); `icon` is a square 40px. */
export type ButtonSize = "xs" | "sm" | "md" | "lg" | "control" | "control-sm" | "nav" | "icon";

const variantCls: Record<ButtonVariant, string> = {
  primary:
    // Disabled is a neutral fill, not faded copper: brown-on-brown text read ~2:1.
    "bg-action font-medium text-on-action hover:bg-action-hover active:bg-action-hover disabled:cursor-not-allowed disabled:bg-action-disabled disabled:text-on-action-disabled disabled:hover:bg-action-disabled disabled:active:bg-action-disabled data-pending:hover:bg-action data-pending:active:bg-action",
  ghost:
    "border border-white/20 text-white/60 hover:border-white/40 hover:text-white/90 disabled:cursor-not-allowed disabled:opacity-60",
  "ghost-dim":
    "border border-white/20 text-white/60 hover:border-transparent hover:bg-white/6 hover:text-white/50 disabled:cursor-not-allowed disabled:opacity-60",
  "ghost-danger":
    "border border-white/10 text-white/50 hover:border-danger/50 hover:text-danger disabled:cursor-not-allowed disabled:opacity-40",
  danger:
    "border border-danger/40 text-danger hover:bg-danger/10 disabled:cursor-not-allowed disabled:opacity-50",
  success:
    "bg-success/15 font-medium text-success hover:bg-success/25 disabled:cursor-not-allowed disabled:opacity-50",
  // Roles, painted with semantic tokens (a theme scope remaps them; see index.css).
  // At a limit (a zoom at its last level): dimmed, and no wash or colour change on hover or press.
  // Opt-in through `data-limit`, set beside `aria-disabled` (not `disabled`: a focused button that turns
  // `disabled` drops focus to <body>). `aria-disabled` alone is no trigger: a pending Button and a
  // confirmed ActionButton carry it too, and keep their full look.
  quiet:
    "text-fg-muted hover:bg-wash-hover hover:text-fg active:bg-wash-selected disabled:cursor-default data-limit:opacity-40 data-limit:hover:bg-transparent data-limit:hover:text-fg-muted data-limit:active:bg-transparent",
  outline: "border border-fg/20 text-fg hover:bg-wash-hover active:bg-wash-selected disabled:cursor-default",
  link: "text-fg underline decoration-fg/30 underline-offset-4 hover:bg-wash-hover active:bg-wash-selected disabled:cursor-default",
  confirmed: "bg-action/75 font-medium text-on-action disabled:cursor-default",
};

const sizeCls: Record<ButtonSize, string> = {
  xs: "px-2 py-1 text-[11px]",
  sm: "px-3 py-1.5 text-sm",
  md: "px-4 py-2 text-sm",
  lg: "px-6 py-2.5 text-sm",
  control: "h-[46px] px-5 text-[15px]",
  "control-sm": "h-10 px-3 text-[15px]",
  /** Control-sm height with the 14px text of a navigation link. */
  nav: "h-10 px-3 text-[14px]",
  icon: "size-10",
};

/**
 * Interaction feedback presets, shared by every primitive (see frontend.md, "Look and feel").
 * Hover is a colour or wash change only, never motion. Press is the one physical "give":
 * a 2% scale-down at pointer-down (Space and Enter held on a button look the same), 100ms,
 * released on pointer-up; reduced motion keeps the colour and drops the scale. Disabled and
 * pending controls do not give.
 */
export const pressGive =
  "cursor-pointer transition duration-100 ease-calm active:scale-[0.98] motion-reduce:active:scale-100 disabled:active:scale-100 aria-disabled:cursor-default aria-disabled:active:scale-100 data-pending:active:scale-100";

/** A clickable row or list item: pointer, hover wash, deeper wash and a lighter give on press. */
export const interactiveRow =
  "cursor-pointer transition duration-100 ease-calm hover:bg-wash-hover active:bg-wash-selected active:scale-[0.99] motion-reduce:active:scale-100";

/**
 * For a row whose background is set by something else (an animated card): a wash laid over it
 * with a pseudo-element, hover and press, no transform (the card is moved by layout animation).
 */
export const interactiveOverlay =
  "cursor-pointer before:pointer-events-none before:absolute before:inset-0 before:transition-colors before:duration-100 before:ease-calm hover:before:bg-white/4 active:before:bg-white/8";

/**
 * The class string of a Button. Router `Link`s and anchors that look like
 * buttons use this instead of copying classes; `Button` itself is built on it.
 */
export function buttonClass({ variant = "primary", size = "md" }: { variant?: ButtonVariant; size?: ButtonSize } = {}): string {
  return `inline-flex items-center justify-center rounded-control outline-offset-2 ${pressGive} data-pending:cursor-default ${variantCls[variant]} ${sizeCls[size]}`;
}
