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
  /**
   * An inline link or text button: on hover it brightens to `fg` and underlines with a quiet
   * decoration. The underline is the answer for text that already rests at `fg` (a job under a
   * company, a candidate's name), where a colour shift alone changes nothing. A 1px sink on press.
   */
  link: "cursor-pointer underline-offset-4 decoration-transparent transition duration-(--duration-hover) ease-calm hover:text-fg hover:underline hover:decoration-fg/50 active:translate-y-(--press-sink) motion-reduce:active:translate-y-0",
  /**
   * The cover link of an `overlay` row: its `::after` spans the row, so the whole row opens the
   * link, and the focus ring is drawn around the row, 2px outside it. Controls nested in the
   * row sit above it (`relative z-10`). The `interactive-cover` class is what `overlay` keys on.
   */
  cover:
    "interactive-cover after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:outline focus-visible:after:outline-1 focus-visible:after:outline-offset-2 focus-visible:after:outline-(--color-focus)",
  /** A tab label: muted until hovered, then `fg`. No underline (the sliding indicator marks the tab), a 1px sink on press. */
  tab: "cursor-pointer transition duration-(--duration-hover) ease-calm hover:text-fg active:translate-y-(--press-sink) motion-reduce:active:translate-y-0",
  /**
   * A clickable table row (the row itself opens the record): a wash on hover and a deeper one on press, off while a nested
   * link or button is hovered, since that control answers with its own hover.
   */
  tableRow:
    "cursor-pointer transition-colors duration-(--duration-hover) ease-calm hover:not-has-[:is(a,button):hover]:bg-wash-hover active:not-has-[:is(a,button):active]:bg-wash-selected",
  /**
   * For a row whose background is set by something else (an animated card): a wash laid over
   * it with a pseudo-element, hover and press, no transform (the card is moved by layout animation).
   * The wash says "this click opens the row", so it stays off while a nested control (a link or
   * button other than the row's own cover link, given `interactive.cover`) is hovered or
   * pressed: that control answers with its own hover instead. The selectors are written out whole: Tailwind only emits classes it can read in the source.
   */
  overlay:
    "cursor-pointer before:pointer-events-none before:absolute before:inset-0 before:transition-colors before:duration-(--duration-press) before:ease-calm hover:not-has-[:is(a:not(.interactive-cover),button):hover]:before:bg-wash-hover active:not-has-[:is(a:not(.interactive-cover),button):active]:before:bg-wash-selected",
} as const;

export type InteractivePreset = keyof typeof interactive;
