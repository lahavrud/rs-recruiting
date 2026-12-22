import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import {
  ToastContext,
  type Toast,
  type ToastAction,
  type ToastContextValue,
  type ToastVariant,
} from "./toastContext";

const DEFAULT_DURATION_MS = 4000;
/** A toast that was held never comes back with less than this left. */
const MIN_RESUME_MS = 3000;

interface Running {
  timer: number;
  startedAt: number;
  remaining: number;
}

interface ProviderProps {
  children: ReactNode;
}

export function ToastProvider({ children }: ProviderProps) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(1);
  const timers = useRef(new Map<number, Running>());
  const [bottomOffset, setBottomOffset] = useState<string | null>(null);

  const dismiss = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
    const running = timers.current.get(id);
    if (running) {
      window.clearTimeout(running.timer);
      timers.current.delete(id);
    }
  }, []);

  const pause = useCallback((id: number) => {
    const running = timers.current.get(id);
    if (!running) return;
    window.clearTimeout(running.timer);
    running.remaining -= Date.now() - running.startedAt;
    running.timer = 0;
  }, []);

  const resume = useCallback(
    (id: number) => {
      const running = timers.current.get(id);
      if (!running || running.timer !== 0) return;
      running.remaining = Math.max(running.remaining, MIN_RESUME_MS);
      running.startedAt = Date.now();
      running.timer = window.setTimeout(() => dismiss(id), running.remaining);
    },
    [dismiss],
  );

  const show = useCallback(
    (
      message: string,
      variant: ToastVariant = "info",
      durationMs = DEFAULT_DURATION_MS,
      action?: ToastAction,
    ) => {
      const id = nextId.current++;
      setToasts((prev) => [...prev, { id, message, variant, duration: durationMs, action }]);
      if (durationMs > 0) {
        const timer = window.setTimeout(() => dismiss(id), durationMs);
        timers.current.set(id, { timer, startedAt: Date.now(), remaining: durationMs });
      }
      return id;
    },
    [dismiss],
  );

  const api = useMemo<ToastContextValue>(
    () => ({
      toasts,
      show,
      success: (message, duration) => show(message, "success", duration),
      error: (message, duration) => show(message, "error", duration ?? 6000),
      info: (message, duration, action) => show(message, "info", duration, action),
      dismiss,
      pause,
      resume,
      bottomOffset,
      setBottomOffset,
    }),
    [toasts, show, dismiss, pause, resume, bottomOffset],
  );

  // Cleanup all timers on unmount.
  useEffect(() => {
    const map = timers.current;
    return () => {
      map.forEach((running) => window.clearTimeout(running.timer));
      map.clear();
    };
  }, []);

  return <ToastContext.Provider value={api}>{children}</ToastContext.Provider>;
}
