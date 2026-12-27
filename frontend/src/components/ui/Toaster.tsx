import { useEffect } from "react";

import Button from "@/components/ui/Button";
import { useToast } from "@/hooks/useToast";

/** Distance from the bottom edge unless a page lifts the viewport (`useToastOffset`). */
const DEFAULT_BOTTOM = "1.5rem";

const variantCls: Record<string, string> = {
  success: "border-success/40 bg-card-raised text-success",
  error: "border-danger/40 bg-card-raised text-danger",
  info: "border-white/15 bg-card-raised text-white/85",
};

/**
 * Bottom-start positioned toast viewport. Mounts inside `<ToastProvider>`
 * via `<AppShell>`. Direction-aware: `inset-inline-start` resolves to the
 * physical right in our forced-RTL document, which reads naturally there.
 *
 * A toast with an `action` (e.g. "Undo") shows a button; the message itself
 * no longer dismisses it. Its timer is held while it is hovered or focused
 * (WCAG 2.2.1). `useToastOffset` lets a page lift the viewport above its own
 * fixed bar (the admin job page on a phone).
 */
export default function Toaster() {
  const { toasts, dismiss, pause, resume, bottomOffset } = useToast();

  // `mouseleave` never reaches the page when the pointer goes straight from a toast onto an iframe
  // (the CV viewer's PDF), which would hold the toast for ever. Losing window focus also releases the hover.
  useEffect(() => {
    if (toasts.length === 0) return;
    const release = () => toasts.forEach((t) => resume(t.id, "hover"));
    window.addEventListener("blur", release);
    return () => window.removeEventListener("blur", release);
  }, [toasts, resume]);
  if (toasts.length === 0) return null;

  return (
    <div
      role="region"
      aria-label="התראות"
      style={{ bottom: bottomOffset ?? DEFAULT_BOTTOM }}
      // Above every dialog, a stacked one included (its overlay is z-[55], content z-[56]): a toast
      // fired from a confirmation, like a failed delete, must not sink under its dimming. Below
      // the CV viewer (z-[70]).
      className="pointer-events-none fixed start-6 z-[60] flex flex-col gap-2"
    >
      {toasts.map((t) => {
        const cls = [
          "pointer-events-auto max-w-sm rounded-md border px-4 py-3 text-sm font-medium",
          "shadow-lg shadow-black/40 text-start",
          variantCls[t.variant] ?? variantCls.info,
        ].join(" ");
        const live = t.variant === "error" ? "assertive" : "polite";
        if (t.action) {
          const { label, onClick } = t.action;
          return (
            <div
              key={t.id}
              role="status"
              aria-live={live}
              onMouseEnter={() => pause(t.id, "hover")}
              onMouseLeave={() => resume(t.id, "hover")}
              onPointerOut={(e) => {
                // Left to nothing (an iframe, outside the window) or to something outside the toast.
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) resume(t.id, "hover");
              }}
              onFocus={() => pause(t.id, "focus")}
              onBlur={() => resume(t.id, "focus")}
              className={`${cls} flex items-center gap-3`}
            >
              <span className="min-w-0">{t.message}</span>
              <Button
                type="button"
                variant="link"
                size="control-sm"
                onClick={() => {
                  dismiss(t.id);
                  onClick();
                }}
                className="-my-1.5 -me-2 shrink-0 font-semibold"
              >
                {label}
              </Button>
            </div>
          );
        }
        return (
          <button
            key={t.id}
            type="button"
            onClick={() => dismiss(t.id)}
            aria-live={live}
            className={`${cls} transition hover:brightness-110`}
          >
            {t.message}
          </button>
        );
      })}
    </div>
  );
}
