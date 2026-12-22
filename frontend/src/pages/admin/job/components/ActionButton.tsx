import { useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";

import { AnimatePresence, motion, useAnimate, useReducedMotion } from "motion/react";

import {
  ARM_MS,
  CHECK_DRAW,
  HOLD_MS,
  LABEL_FADE_S,
  PRESS_DIM_S,
  PUSH,
  FADE_S,
} from "@/components/admin/workspace/adminMotion";
import Button from "@/components/ui/Button";

import { useAnnounce } from "../announce";

type Phase = "idle" | "pending" | "done";

export interface ActionButtonHandle {
  press: () => void;
}

/**
 * A button that answers for itself. Pressed: the label dims and the button is
 * inert while the request runs. Answered: the same verb in past tense with a
 * check that draws, held ~0.9 s, then `onSettled`. Failed: one push, then
 * `onFailed`; the parent shows the message right under it.
 *
 * Presses within ARM_MS of the button appearing are ignored unless the pointer
 * went down after it appeared, so a double click on the previous page's button
 * cannot approve the next candidate. Nothing is scheduled after unmount: if the
 * admin moved elsewhere while the request was in flight, the answer is dropped.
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
  const announce = useAnnounce();
  const [scope, animate] = useAnimate<HTMLButtonElement>();
  const [phase, setPhase] = useState<Phase>("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const alive = useRef(true);
  const mountedAt = useRef(0);
  const pointerAt = useRef(0);
  const settled = useRef(onSettled);
  const busy = useRef(false);

  useEffect(() => {
    settled.current = onSettled;
  }, [onSettled]);
  useEffect(() => {
    alive.current = true;
    mountedAt.current = performance.now();
    return () => {
      alive.current = false;
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  async function press() {
    if (busy.current) return;
    busy.current = true;
    announce("");
    setPhase("pending");
    try {
      await onPress();
    } catch (err) {
      busy.current = false;
      if (!alive.current) return;
      setPhase("idle");
      if (!reduced && scope.current) void animate(scope.current, { x: [-6, 0] }, PUSH);
      onFailed?.(err);
      return;
    }
    if (!alive.current) return;
    setPhase("done");
    // Only once the server has accepted; the page-level region outlives this button.
    announce(doneLabel);
    timer.current = setTimeout(() => settled.current?.(), HOLD_MS);
  }

  useImperativeHandle(ref, () => ({ press: () => void press() }));

  function onClick() {
    const armed = performance.now() - mountedAt.current >= ARM_MS || pointerAt.current > mountedAt.current;
    if (armed) void press();
  }

  const done = phase === "done";
  const buttonVariant = variant === "quiet" ? "quiet" : done ? "confirmed" : "primary";
  return (
    <>
    <Button
      ref={scope}
      type="button"
      variant={buttonVariant}
      size="control"
      // Not `disabled`: that paints the neutral disabled look, and a pending press stays copper on
      // purpose (the label dims instead). `press()`'s busy guard makes further clicks no-ops.
      aria-disabled={phase !== "idle"}
      data-pending={phase === "pending" ? "" : undefined}
      aria-busy={phase === "pending"}
      onPointerDown={() => (pointerAt.current = performance.now())}
      onClick={onClick}
      className={variant === "primary" ? "min-w-[200px]" : ""}
    >
      <motion.span
        animate={{ opacity: phase === "pending" ? 0.45 : 1 }}
        transition={{ duration: PRESS_DIM_S }}
        className="inline-flex items-center gap-2"
      >
        <AnimatePresence initial={false} mode="popLayout">
          <motion.span
            key={done ? doneLabel : label}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: reduced ? FADE_S : LABEL_FADE_S }}
          >
            {done ? doneLabel : label}
          </motion.span>
        </AnimatePresence>
        {done && (
          <svg viewBox="0 0 18 18" aria-hidden="true" className="size-[17px] fill-none stroke-current stroke-[2.2]" strokeLinecap="round" strokeLinejoin="round">
            <motion.path
              d="M3.5 9.5l3.5 3.5 7.5-8"
              initial={{ pathLength: reduced ? 1 : 0 }}
              animate={{ pathLength: 1 }}
              transition={reduced ? { duration: 0 } : { ...CHECK_DRAW, delay: 0.04 }}
            />
          </svg>
        )}
      </motion.span>
    </Button>
    </>
  );
}
