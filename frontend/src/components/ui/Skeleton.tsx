import { cx } from "@/design/cx";

export type SkeletonShape = "line" | "block" | "circle" | "row";

const SHAPE: Record<SkeletonShape, string> = {
  line: "rounded-control bg-skeleton",
  block: "rounded-control bg-skeleton",
  circle: "rounded-full bg-skeleton",
  /** A placeholder that is a row's own surface (a list of rows before data). */
  row: "bg-surface-row",
};

interface SkeletonProps {
  /** Size and placement; the shape and colour come from `shape`. */
  className?: string;
  shape?: SkeletonShape;
  /** Staggers the pulse of a list of skeletons (ms). */
  delayMs?: number;
  /** `span` inside phrasing content (a button, a line of text); give it `inline-block`. */
  as?: "div" | "span";
}

/**
 * A placeholder sized like the content it stands for, so nothing shifts when the data lands.
 * Decoration only (`aria-hidden`): the region around it says "loading". It pulses only when
 * the user allows motion.
 */
export default function Skeleton({ className, shape = "block", delayMs, as: Tag = "div" }: SkeletonProps) {
  return (
    <Tag
      aria-hidden="true"
      className={cx("motion-safe:animate-pulse", SHAPE[shape], className)}
      style={delayMs ? { animationDelay: `${delayMs}ms` } : undefined}
    />
  );
}
