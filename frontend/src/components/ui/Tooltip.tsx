/**
 * Which edge of its control a tooltip under it is pinned to. Unset, it keeps its static position:
 * centred under a control that centres its content (Button, an icon link), after the text in an
 * inline one (a note's author or date).
 */
export type TooltipAlign = "start" | "end";

/** Where the tooltip opens: under the control, or beside it on its inline-end side (an icon rail). */
export type TooltipSide = "bottom" | "end";

const PLACE: Record<TooltipSide, string> = {
  bottom: "top-full mt-1",
  end: "start-full top-1/2 ms-2 -translate-y-1/2",
};

const ALIGN: Record<TooltipAlign, string> = { start: "start-0", end: "end-0" };

/**
 * The label of a control that shows only an icon (or a short value), shown on hover, on keyboard
 * focus, while pressed, and on a touch screen while the control has focus (Tailwind's `hover:`
 * does not apply to touch). Use it instead of a native `title`, which keyboard and touch users
 * never see.
 *
 * It is decoration: the control carries the same words as its accessible name (`aria-label`, or
 * an `sr-only` label), and the classes `group relative` that place and reveal the tooltip.
 *
 * Its `z-20` counts only inside the nearest stacking context. A control dimmed with `opacity` (the
 * `inactive` look of every Button variant but `quiet`, which dims its colour) or scaled by the press
 * give is one, so content later in the page can paint over the tip, and opacity dims the tip too.
 * Over a positioned neighbour, lift the control's row (`relative z-10`, as the CV zoom bar does).
 */
export default function Tooltip({
  label,
  align,
  side = "bottom",
  touchFocus = true,
  className = "",
}: {
  label: string;
  /** `start`/`end`: for a control at that content edge, so the tooltip opens inward (`bottom` only). */
  align?: TooltipAlign;
  side?: TooltipSide;
  /**
   * Shown while its control has focus on a touch screen (default). Off where a tap leaves the tip
   * over what the control acts on (the CV reader's bars, over the CV): it then shows only while pressed.
   */
  touchFocus?: boolean;
  /** Where it is off (`max-md:hidden`, for a label that is visible there). */
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      data-tooltip=""
      // A hidden tooltip still takes layout room: one past the end edge made the page scroll
      // sideways, hence `align`. Raised surface and fg: the pair every theme maps, the paper
      // sheet included.
      className={`${PLACE[side]} ${side === "bottom" && align ? ALIGN[align] : ""} pointer-events-none absolute z-20 whitespace-nowrap rounded-sm bg-surface-raised px-2 py-1 text-meta text-fg opacity-0 shadow-admin-pop transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100 group-active:opacity-100 ${touchFocus ? "pointer-coarse:group-focus:opacity-100" : ""} ${className}`}
    >
      {label}
    </span>
  );
}
