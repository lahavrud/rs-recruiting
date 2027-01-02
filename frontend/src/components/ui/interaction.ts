import { interactive } from "@/design/interactive";

export type ButtonVariant =
  | "primary"
  | "secondary"
  | "quiet"
  | "outline"
  | "link"
  | "confirmed"
  | "destructive"
  /** A rare destructive act that a confirmation guards: quiet at rest, destructive red on hover. */
  | "destructive-quiet"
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
    "bg-action font-medium text-on-action hover:bg-action-hover active:bg-action-hover disabled:cursor-not-allowed disabled:bg-action-disabled disabled:text-on-action-disabled disabled:hover:bg-action-disabled disabled:active:bg-action-disabled data-pending:hover:bg-action data-pending:active:bg-action",
  // Roles, painted with semantic tokens (a theme scope remaps them; see design/tokens.css).
  secondary:
    "border border-line-strong text-fg-muted hover:border-fg/40 hover:text-fg disabled:cursor-not-allowed disabled:opacity-60",
  destructive:
    // No hover wash. It was left out when a /10 wash put danger text under 4.5:1 on the dialog surface; at today's danger it would read 4.84.
    "border border-destructive/40 text-destructive hover:border-destructive disabled:cursor-not-allowed disabled:opacity-50",
  // Kept wash-free like `destructive`: a wash would sit under the text and cost contrast.
  "destructive-quiet":
    "text-fg-muted hover:text-destructive active:text-destructive focus-visible:text-destructive disabled:cursor-not-allowed disabled:opacity-50",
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
  quiet:
    "text-fg-muted hover:bg-wash-hover hover:text-fg active:bg-wash-selected disabled:cursor-default",
  outline: "border border-fg/20 text-fg hover:bg-wash-hover active:bg-wash-selected disabled:cursor-default",
  link: "text-fg underline decoration-fg/30 underline-offset-4 hover:bg-wash-hover active:bg-wash-selected disabled:cursor-default",
  // Dark text on copper-light at 85%: 4.6:1 at worst (copper at 75% read 3.5:1).
  confirmed: "bg-copper-light/85 font-medium text-on-action disabled:cursor-default",
};

/**
 * `Button inactive` (focusable, unavailable): the variant's resting look, dimmed, with every hover
 * and press change cancelled, so the control never answers the hand. Set beside `aria-disabled`,
 * never `disabled` (a focused button that turns `disabled` drops focus to <body>). `aria-disabled`
 * alone is no trigger: a pending Button and a confirmed ActionButton carry it too and keep their
 * full look. Each entry mirrors the `hover:`/`active:` rules of its variant above.
 */
const INACTIVE = "data-inactive:cursor-not-allowed";
const DIM = `${INACTIVE} data-inactive:opacity-60`;
const inactiveCls: Record<ButtonVariant, string> = {
  // Its neutral fill is the `disabled:` look, not a dim.
  primary: `${INACTIVE} data-inactive:bg-action-disabled data-inactive:text-on-action-disabled data-inactive:hover:bg-action-disabled data-inactive:active:bg-action-disabled`,
  secondary: `${DIM} data-inactive:hover:border-line-strong data-inactive:hover:text-fg-muted`,
  destructive: `${DIM} data-inactive:hover:border-destructive/40`,
  // Focus keeps its red: it marks where the keyboard is, not an answer to the hand.
  "destructive-quiet": `${DIM} data-inactive:hover:text-fg-muted data-inactive:active:text-fg-muted`,
  dismiss: `${DIM} data-inactive:hover:border-(--dismiss-border) data-inactive:hover:bg-transparent data-inactive:hover:text-(--dismiss-fg) data-inactive:active:bg-transparent`,
  ghost: `${DIM} data-inactive:hover:border-white/20 data-inactive:hover:text-white/60`,
  "ghost-dim": `${DIM} data-inactive:hover:border-white/20 data-inactive:hover:bg-transparent data-inactive:hover:text-white/60`,
  "ghost-danger": `${DIM} data-inactive:hover:border-white/10 data-inactive:hover:text-white/50`,
  danger: `${DIM} data-inactive:hover:bg-transparent`,
  success: `${DIM} data-inactive:hover:bg-success/15`,
  // At a limit (a zoom at its last level): dimmer than the rest, as it always was. Dimmed by its
  // colour, not `opacity`: opacity would dim a Tooltip inside it too, and make the button a stacking
  // context that later content paints over (the CV canvas over the zoom tips, review of #1350).
  quiet: `${INACTIVE} data-inactive:text-fg-muted/40 data-inactive:hover:bg-transparent data-inactive:hover:text-fg-muted/40 data-inactive:active:bg-transparent`,
  outline: `${DIM} data-inactive:hover:bg-transparent data-inactive:active:bg-transparent`,
  link: `${DIM} data-inactive:hover:bg-transparent data-inactive:active:bg-transparent`,
  confirmed: DIM,
};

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
  return `inline-flex items-center justify-center rounded-control outline-offset-2 ${pressGive} data-pending:cursor-default ${variantCls[variant]} ${inactiveCls[variant]} ${sizeCls[size]}`;
}
