import { createContext } from "react";

export type ToastVariant = "success" | "error" | "info";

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
  /** Hold a toast's timer while it is hovered or focused, and let it run again afterwards. */
  pause: (id: number) => void;
  resume: (id: number) => void;
}

export interface ToastContextValue extends ToastApi {
  toasts: Toast[];
  /** Distance of the viewport from the bottom edge (CSS length); null = the default. */
  bottomOffset: string | null;
  setBottomOffset: (offset: string | null) => void;
}

export const ToastContext = createContext<ToastContextValue | null>(null);
