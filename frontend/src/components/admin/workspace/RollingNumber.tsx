import { useState } from "react";

import { AnimatePresence, motion, useReducedMotion } from "motion/react";

const SPRING = { type: "spring", stiffness: 420, damping: 38 } as const;
const ROLL_PX = 10;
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
  const shift = reduce ? 0 : ROLL_PX;
  return (
    <span className="relative inline-flex h-[1.25em] items-center overflow-hidden tabular-nums">
      <AnimatePresence initial={false} mode="popLayout" custom={dir}>
        <motion.span
          key={value}
          custom={dir}
          variants={{
            enter: (d: number) => ({ y: d * shift, opacity: 0 }),
            center: { y: 0, opacity: 1 },
            exit: (d: number) => ({ y: -d * shift, opacity: 0 }),
          }}
          initial="enter"
          animate="center"
          exit="exit"
          transition={reduce ? FADE : SPRING}
        >
          {value}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}
