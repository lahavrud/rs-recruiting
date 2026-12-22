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
}

export interface ToastContextValue extends ToastApi {
  toasts: Toast[];
}

export const ToastContext = createContext<ToastContextValue | null>(null);
