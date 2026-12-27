import type { ReactNode } from "react";

import { AnimatePresence, motion, useReducedMotion } from "motion/react";

import { ACCORDION } from "@/design/motion";

interface CollapseProps {
  show: boolean;
  id?: string;
  className?: string;
  children: ReactNode;
}

/**
 * Content that opens and closes in place: its height glides with the accordion tween. Under reduced
 * motion it is mounted and removed in the same commit, with no animation. Closed content is not in
 * the DOM, so nothing in it can take focus.
 */
export default function Collapse({ show, id, className, children }: CollapseProps) {
  const reduced = useReducedMotion();
  if (reduced) {
    return show ? (
      <div id={id} className={className}>
        {children}
      </div>
    ) : null;
  }
  return (
    <AnimatePresence initial={false}>
      {show && (
        <motion.div
          id={id}
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: "auto", opacity: 1 }}
          exit={{ height: 0, opacity: 0 }}
          transition={ACCORDION}
          className={`overflow-hidden ${className ?? ""}`}
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
