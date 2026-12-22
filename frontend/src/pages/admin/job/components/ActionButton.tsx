import { useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";

import { AnimatePresence, motion, useAnimate, useReducedMotion } from "motion/react";

import { ARM_MS, HOLD_MS, PUSH, calm } from "../jobMotion";

type Phase = "idle" | "pending" | "done";

export interface ActionButtonHandle {
  press: () => void;
}

const BASE =
  "relative inline-flex h-[46px] items-center justify-center gap-2 rounded-sm px-5 text-[15px] font-medium outline-offset-2 transition-colors";
const PRIMARY = "min-w-[200px] bg-copper text-void hover:bg-gold";
const QUIET = "text-admin-muted hover:bg-white/6 hover:text-admin-text";

/**
 * A button that answers for itself. Pressed: the label dims and the button is
 * inert while the request runs. Answered: the same verb in past tense with a
 * check that draws, held for ~0.9 s, then `onSettled`. Failed: one push and
 * `onFailed`, the parent shows the message right under it.
 *
 * Presses within ARM_MS of the button appearing are ignored unless the pointer
 * went down after it appeared, so a double click on the previous page's button
 * cannot approve the next candidate.
 */
export default function ActionButton({
  label,
  doneLabel,
  onPress,
  onSettled,
  onFailed,
  variant = "primary",
  ref,
}: {
  label: string;
  doneLabel: string;
  /** Resolves when the server accepted the change, rejects when it did not. */
  onPress: () => Promise<void>;
  onSettled?: () => void;
  onFailed?: (error: unknown) => void;
  variant?: "primary" | "quiet";
  ref?: Ref<ActionButtonHandle>;
}) {
  const reduced = useReducedMotion();
  const [scope, animate] = useAnimate<HTMLButtonElement>();
  const [phase, setPhase] = useState<Phase>("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedAt = useRef(0);
  const pointerAt = useRef(0);
  const settled = useRef(onSettled);
  const busy = useRef(false);

  useEffect(() => {
    settled.current = onSettled;
  }, [onSettled]);
  useEffect(() => {
    mountedAt.current = performance.now();
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  async function press() {
    if (busy.current) return;
    busy.current = true;
    setPhase("pending");
    try {
      await onPress();
    } catch (err) {
      busy.current = false;
      setPhase("idle");
      if (!reduced && scope.current) void animate(scope.current, { x: [-6, 0] }, PUSH);
      onFailed?.(err);
      return;
    }
    setPhase("done");
    timer.current = setTimeout(() => settled.current?.(), HOLD_MS);
  }

  useImperativeHandle(ref, () => ({ press: () => void press() }));

  function onClick() {
    const armed = performance.now() - mountedAt.current >= ARM_MS || pointerAt.current > mountedAt.current;
    if (armed) void press();
  }

  const done = phase === "done";
  const text = done ? doneLabel : label;
  return (
    <button
      ref={scope}
      type="button"
      disabled={phase !== "idle"}
      aria-busy={phase === "pending"}
      onPointerDown={() => (pointerAt.current = performance.now())}
      onClick={onClick}
      className={`${BASE} ${variant === "primary" ? PRIMARY : QUIET} disabled:cursor-default ${
        done ? "!bg-copper/75" : ""
      }`}
    >
      <motion.span
        animate={{ opacity: phase === "pending" ? 0.45 : 1 }}
        transition={{ duration: 0.12 }}
        className="inline-flex items-center gap-2"
      >
        <AnimatePresence initial={false} mode="popLayout">
          <motion.span
            key={text}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: reduced ? 0.12 : 0.16 }}
          >
            {text}
          </motion.span>
        </AnimatePresence>
        {done && (
          <svg viewBox="0 0 18 18" aria-hidden="true" className="size-[17px] fill-none stroke-current stroke-[2.2]" strokeLinecap="round" strokeLinejoin="round">
            <motion.path
              d="M3.5 9.5l3.5 3.5 7.5-8"
              initial={{ pathLength: reduced ? 1 : 0 }}
              animate={{ pathLength: 1 }}
              transition={reduced ? { duration: 0 } : { ...calm(0.28), delay: 0.04 }}
            />
          </svg>
        )}
      </motion.span>
    </button>
  );
}
