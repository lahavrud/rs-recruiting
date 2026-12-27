import { interactive } from "@/design/interactive";

export type ButtonVariant =
  | "primary"
  | "secondary"
  | "quiet"
  | "outline"
  | "link"
  | "confirmed"
  | "destructive"
  /** A shared dialog's cancel: the legacy ghost on the site, `quiet` under the admin theme (design/tokens.css). */
  | "dismiss"
  /** @deprecated The site look of `secondary`; use `secondary`. */
  | "ghost"
  /** @deprecated */
  | "ghost-dim"
  /** @deprecated The site look of `destructive`; use `destructive`. */
  | "ghost-danger"
  /** @deprecated The site look of `destructive`; use `destructive`. */
  | "danger"
  /** @deprecated */
  | "success";
/** `control` and `control-sm` are the two control heights (46px, 40px); `icon` is a square 40px. */
export type ButtonSize = "xs" | "sm" | "md" | "lg" | "control" | "control-sm" | "nav" | "icon";

const variantCls: Record<ButtonVariant, string> = {
  primary:
    // Disabled is a neutral fill, not faded copper: brown-on-brown text read ~2:1.
    "bg-action font-medium text-on-action hover:bg-action-hover active:bg-action-hover disabled:cursor-not-allowed disabled:bg-action-disabled disabled:text-on-action-disabled disabled:hover:bg-action-disabled disabled:active:bg-action-disabled data-pending:hover:bg-action data-pending:active:bg-action data-inactive:cursor-not-allowed data-inactive:bg-action-disabled data-inactive:text-on-action-disabled data-inactive:hover:bg-action-disabled data-inactive:active:bg-action-disabled",
  // Roles, painted with semantic tokens (a theme scope remaps them; see design/tokens.css).
  secondary:
    "border border-line-strong text-fg-muted hover:border-fg/40 hover:text-fg disabled:cursor-not-allowed disabled:opacity-60",
  destructive:
    // No hover wash. It was left out when a /10 wash put danger text under 4.5:1 on the dialog surface; at today's danger it would read 4.84.
    "border border-destructive/40 text-destructive hover:border-destructive disabled:cursor-not-allowed disabled:opacity-50",
  dismiss:
    "border border-(--dismiss-border) text-(--dismiss-fg) hover:border-(--dismiss-border-hover) hover:bg-(--dismiss-wash-hover) hover:text-(--dismiss-fg-hover) active:bg-(--dismiss-wash-active) disabled:cursor-not-allowed disabled:opacity-60",
  // Legacy, painted with raw values. Each keeps its own class string (not an alias of its
  // role) until its last site caller moves, so the public pages render byte-for-byte the same.
  ghost:
    "border border-white/20 text-white/60 hover:border-white/40 hover:text-white/90 disabled:cursor-not-allowed disabled:opacity-60",
  "ghost-dim":
    "border border-white/20 text-white/60 hover:border-transparent hover:bg-white/6 hover:text-white/50 disabled:cursor-not-allowed disabled:opacity-60",
  "ghost-danger":
    "border border-white/10 text-white/50 hover:border-danger/50 hover:text-danger disabled:cursor-not-allowed disabled:opacity-40",
  danger:
    "border border-danger/40 text-danger hover:bg-danger/10 disabled:cursor-not-allowed disabled:opacity-50",
  // Hover lightens the tint: a deeper one put the text under 4.5:1 (/25 read 3.8).
  success:
    "bg-success/15 font-medium text-success hover:bg-success/10 disabled:cursor-not-allowed disabled:opacity-50",
  // At a limit (a zoom at its last level): dimmed, and no wash or colour change on hover or press.
  // Opt-in through `data-limit`, set beside `aria-disabled` (not `disabled`: a focused button that turns
  // `disabled` drops focus to <body>). `aria-disabled` alone is no trigger: a pending Button and a
  // confirmed ActionButton carry it too, and keep their full look.
  quiet:
    "text-fg-muted hover:bg-wash-hover hover:text-fg active:bg-wash-selected disabled:cursor-default data-limit:opacity-40 data-limit:hover:bg-transparent data-limit:hover:text-fg-muted data-limit:active:bg-transparent",
  outline: "border border-fg/20 text-fg hover:bg-wash-hover active:bg-wash-selected disabled:cursor-default",
  link: "text-fg underline decoration-fg/30 underline-offset-4 hover:bg-wash-hover active:bg-wash-selected disabled:cursor-default",
  // Dark text on copper-light at 85%: 4.6:1 at worst (copper at 75% read 3.5:1).
  confirmed: "bg-copper-light/85 font-medium text-on-action disabled:cursor-default",
};

/** `Button inactive` on the other variants: dimmed like their `disabled:` look (primary has its own neutral fill above). */
const INACTIVE_CLS = "data-inactive:cursor-not-allowed data-inactive:opacity-60";

const sizeCls: Record<ButtonSize, string> = {
  xs: "px-2 py-1 text-(length:--fs-label)",
  sm: "px-3 py-1.5 text-sm",
  md: "px-4 py-2 text-sm",
  lg: "px-6 py-2.5 text-sm",
  control: "h-control px-5 text-(length:--text-body)",
  "control-sm": "h-control-sm px-3 text-(length:--text-body)",
  /** Control-sm height with the small text of a navigation link. Sizes set the font size only (the site is 15/14px, the admin rem). */
  nav: "h-control-sm px-3 text-(length:--text-small)",
  icon: "size-control-sm",
};

/**
 * Interaction feedback presets, shared by every primitive (see frontend.md, "Look and feel").
 * The source is design/interactive.ts; these are its long-standing names.
 */
/** The press give: a 2% scale-down at pointer-down, released on pointer-up. */
export const pressGive = interactive.press;

/** A clickable row or list item: pointer, hover wash, deeper wash and a lighter give on press. */
export const interactiveRow = interactive.row;

/** A wash laid over a row whose background is set by something else (an animated card). */
export const interactiveOverlay = interactive.overlay;

/**
 * The class string of a Button. Router `Link`s and anchors that look like
 * buttons use this instead of copying classes; `Button` itself is built on it.
 */
export function buttonClass({ variant = "primary", size = "md" }: { variant?: ButtonVariant; size?: ButtonSize } = {}): string {
  const inactive = variant === "primary" ? "" : INACTIVE_CLS;
  return `inline-flex items-center justify-center rounded-control outline-offset-2 ${pressGive} data-pending:cursor-default ${variantCls[variant]} ${inactive} ${sizeCls[size]}`.replace(/ {2,}/g, " ");
}
