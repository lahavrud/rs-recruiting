/**
 * Interaction feedback presets (layer 1): how anything clickable answers the hand.
 * Every primitive builds its states from these, never from its own classes.
 *
 * - Hover is a colour or wash change only: nothing moves, scales or lifts on hover.
 * - Press is the one physical "give" at pointer-down (`--press-scale`, `--duration-press`,
 *   `ease-calm`), with a deeper wash, released on pointer-up. Enter and Space held on a
 *   button look the same. Disabled and pending controls do not give.
 * - Reduced motion keeps the colour and the wash and drops the scale.
 *
 * Tokens: `--press-scale`, `--press-sink`, `--duration-press`, `--duration-hover` (tokens.css).
 */

/** The press give alone, for a control that paints its own hover and press colours (Button). */
const press =
  "cursor-pointer transition duration-(--duration-press) ease-calm active:scale-(--press-scale) motion-reduce:active:scale-100 disabled:active:scale-100 aria-disabled:cursor-default aria-disabled:active:scale-100 data-pending:active:scale-100";

/** Washes: hover, then a deeper one while pressed. */
const wash = "hover:bg-wash-hover active:bg-wash-selected";

export const interactive = {
  press,
  /** A clickable row or list item: hover wash, deeper wash and a lighter give on press. */
  row: "cursor-pointer transition duration-(--duration-press) ease-calm hover:bg-wash-hover active:bg-wash-selected active:scale-[0.99] motion-reduce:active:scale-100",
  /** A navigation item, tab or menu item: the text brightens, a wash, and the press give. */
  item: `${press} ${wash} hover:text-fg`,
  /** An icon-only button: muted at rest, brightens with a wash on hover, gives on press. */
  icon: `${press} ${wash} text-fg-muted hover:text-fg`,
  /** An inline link: a colour shift on hover, a 1px sink on press. */
  link: "cursor-pointer transition duration-(--duration-hover) ease-calm hover:text-fg active:translate-y-(--press-sink) motion-reduce:active:translate-y-0",
  /**
   * For a row whose background is set by something else (an animated card): a wash laid over
   * it with a pseudo-element, hover and press, no transform (the card is moved by layout animation).
   */
  overlay:
    "cursor-pointer before:pointer-events-none before:absolute before:inset-0 before:transition-colors before:duration-(--duration-press) before:ease-calm hover:before:bg-white/4 active:before:bg-white/8",
} as const;

export type InteractivePreset = keyof typeof interactive;
