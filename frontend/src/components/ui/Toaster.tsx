import { useToast } from "@/hooks/useToast";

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
 * no longer dismisses it. `--toast-offset` lets a page lift the viewport above
 * its own fixed bar (the admin job page on a phone).
 */
export default function Toaster() {
  const { toasts, dismiss } = useToast();
  if (toasts.length === 0) return null;

  return (
    <div
      role="region"
      aria-label="התראות"
      style={{ bottom: "var(--toast-offset, 1.5rem)" }}
      className="pointer-events-none fixed inset-inline-start-6 z-50 flex flex-col gap-2"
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
            <div key={t.id} role="status" aria-live={live} className={`${cls} flex items-center gap-3`}>
              <span className="min-w-0">{t.message}</span>
              <button
                type="button"
                onClick={() => {
                  dismiss(t.id);
                  onClick();
                }}
                className="-my-1.5 -me-2 h-10 shrink-0 rounded-sm px-3 font-semibold underline decoration-white/30 underline-offset-4 hover:bg-white/8"
              >
                {label}
              </button>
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
