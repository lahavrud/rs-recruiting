import { createContext } from "react";

/** Why a toast timer is held: the pointer is over it, or focus is inside it. */
export type ToastHold = "hover" | "focus";

export type ToastVariant = "success" | "error" | "info";

/** How long a toast with an Undo stays up (ms): long enough to read it and reach the button. */
export const UNDO_MS = 6000;

/** A button on the toast ("Undo"). Pressing it runs `onClick` and dismisses the toast. */
export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface Toast {
  id: number;
  message: string;
  variant: ToastVariant;
  duration: number;
  action?: ToastAction;
}

export interface ToastApi {
  /** Returns the toast id, so the caller can `dismiss` it early. */
  show: (
    message: string,
    variant?: ToastVariant,
    durationMs?: number,
    action?: ToastAction,
  ) => number;
  success: (message: string, durationMs?: number) => number;
  error: (message: string, durationMs?: number) => number;
  info: (message: string, durationMs?: number, action?: ToastAction) => number;
  dismiss: (id: number) => void;
  /**
   * Hold a toast timer while it is hovered or focused, and let it run again
   * once every hold is released (hover and focus are counted separately).
   */
  pause: (id: number, hold: ToastHold) => void;
  resume: (id: number, hold: ToastHold) => void;
}

export interface ToastContextValue extends ToastApi {
  toasts: Toast[];
  /** Distance of the viewport from the bottom edge (CSS length); null = the default. */
  bottomOffset: string | null;
  setBottomOffset: (offset: string | null) => void;
}

export const ToastContext = createContext<ToastContextValue | null>(null);
