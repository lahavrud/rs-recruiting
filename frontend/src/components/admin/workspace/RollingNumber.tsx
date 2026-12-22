import { useState } from "react";

import { AnimatePresence, motion, useReducedMotion } from "motion/react";

const SPRING = { type: "spring", stiffness: 420, damping: 38 } as const;
// Exit and enter overlap a little, so the ring is never empty mid-roll.
const ENTER = { y: SPRING, opacity: { duration: 0.15 } } as const;
const EXIT = { y: SPRING, opacity: { duration: 0.12, delay: 0.08 } } as const;
const FADE = { duration: 0.12 } as const;

/**
 * A number that rolls vertically to its new value when it changes (up when it
 * grew, down when it shrank). It does not animate on first render and an
 * unchanged value never moves. With reduced motion it cross-fades instead.
 */
export default function RollingNumber({ value }: { value: number }) {
  const reduce = useReducedMotion();
  const [prev, setPrev] = useState(value);
  const [dir, setDir] = useState(1);
  if (prev !== value) {
    setDir(value > prev ? 1 : -1);
    setPrev(value);
  }
  // A full box height, so the old digit clears the clip window completely.
  const shift = reduce ? 0 : 100;
  return (
    <span className="relative inline-flex h-[1.25em] items-center overflow-hidden tabular-nums">
      <AnimatePresence initial={false} mode="popLayout" custom={dir}>
        <motion.span
          key={value}
          custom={dir}
          variants={{
            enter: (d: number) => ({ y: `${d * shift}%`, opacity: 0.4 }),
            center: { y: "0%", opacity: 1, transition: reduce ? FADE : ENTER },
            exit: (d: number) => ({
              y: `${-d * shift}%`,
              opacity: 0,
              transition: reduce ? FADE : EXIT,
            }),
          }}
          initial="enter"
          animate="center"
          exit="exit"
        >
          {value}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}
