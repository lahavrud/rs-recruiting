import { useId, useState } from "react";

import { useTranslation } from "react-i18next";

import { ADMIN_INPUT_CLS } from "@/styles/forms";

import Button from "./Button";
import Dialog from "./Dialog";

interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?:
    | "primary"
    | "destructive"
    /** @deprecated The site look of `destructive` (kept so the site renders as before); use `destructive`. */
    | "danger";
  onConfirm: () => void | Promise<void>;
  isPending?: boolean;
  /** Where focus goes on close if the control that opened this is gone (see Dialog). */
  restoreFocusTo?: () => HTMLElement | null;
  /**
   * For an act that cannot be undone: the confirm button stays disabled until this exact
   * text (spaces aside) is typed into a field labelled `label`.
   */
  confirmPhrase?: { value: string; label: string };
}

/** Typed text against the phrase: case and runs of spaces don't count. */
function phraseMatches(typed: string, phrase: string): boolean {
  const norm = (s: string) => s.replace(/\s+/g, " ").trim().toLocaleLowerCase();
  return norm(typed) !== "" && norm(typed) === norm(phrase);
}

/**
 * Confirmation modal that replaces `window.confirm(...)`. The confirm
 * action can be sync or async; `isPending` lets the caller disable the
 * button while a request is in flight.
 */
export default function ConfirmDialog({
  open,
  onOpenChange,
  title,
  message,
  confirmLabel,
  cancelLabel,
  variant = "primary",
  onConfirm,
  isPending = false,
  restoreFocusTo,
  confirmPhrase,
}: ConfirmDialogProps) {
  const { t } = useTranslation('common');
  const [typed, setTyped] = useState("");
  // A reopened dialog asks again, however it was closed (its own buttons, or the parent's `open`).
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (!open) setTyped("");
  }
  const phraseId = useId();
  const isLocked = confirmPhrase != null && !phraseMatches(typed, confirmPhrase.value);
  const setOpen = onOpenChange;
  const confirmText = confirmLabel ?? t("common:confirm");
  const cancelText = cancelLabel ?? t("common:cancel");

  return (
    <Dialog
      open={open}
      onOpenChange={setOpen}
      title={title}
      description={message}
      size="sm"
      restoreFocusTo={restoreFocusTo}
      footer={
        <>
          <Button
            type="button"
            variant="dismiss"
            onClick={() => setOpen(false)}
            disabled={isPending}
          >
            {cancelText}
          </Button>
          <Button
            type="button"
            variant={variant}
            onClick={() => void onConfirm()}
            pending={isPending}
            disabled={isLocked}
          >
            {isPending ? t("common:loading") : confirmText}
          </Button>
        </>
      }
    >
      {confirmPhrase && (
        <div>
          <label htmlFor={phraseId} className="block text-small text-fg-muted">
            {confirmPhrase.label}
          </label>
          <input
            id={phraseId}
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !isLocked && !isPending) void onConfirm();
            }}
            autoComplete="off"
            spellCheck={false}
            dir="auto"
            className={`mt-2 ${ADMIN_INPUT_CLS}`}
          />
        </div>
      )}
    </Dialog>
  );
}
