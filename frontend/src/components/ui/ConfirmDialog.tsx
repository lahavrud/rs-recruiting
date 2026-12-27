import { useTranslation } from "react-i18next";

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
}: ConfirmDialogProps) {
  const { t } = useTranslation('common');
  const confirmText = confirmLabel ?? t("common:confirm");
  const cancelText = cancelLabel ?? t("common:cancel");

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      description={message}
      size="sm"
      restoreFocusTo={restoreFocusTo}
      footer={
        <>
          <Button
            type="button"
            variant="dismiss"
            onClick={() => onOpenChange(false)}
            disabled={isPending}
          >
            {cancelText}
          </Button>
          <Button
            type="button"
            variant={variant}
            onClick={() => void onConfirm()}
            pending={isPending}
          >
            {isPending ? t("common:loading") : confirmText}
          </Button>
        </>
      }
    />
  );
}
