import { useId, type ReactNode, type Ref } from "react";

import Button from "@/components/ui/Button";
import Collapse from "@/components/ui/Collapse";

interface ExpandRowProps {
  label: string;
  /** The muted line under the label: a state, a count. */
  status?: ReactNode;
  /** The quiet button at the row's end; without it the row only reports. */
  actionLabel?: string;
  open?: boolean;
  onToggle?: () => void;
  /** The action is inert for now (the form under the row holds something that closing would lose). */
  actionDisabled?: boolean;
  /** For returning focus to the button when the row closes. */
  actionRef?: Ref<HTMLButtonElement>;
  /** An anchor a link can name (`#recovery`); focusable by script, never a Tab stop. */
  id?: string;
  /** What unfolds under the row (only mounted while open). */
  children?: ReactNode;
}

/**
 * A setting that is a status line until it is acted on: the label and status on one side, a quiet
 * action on the other, and the form unfolding inline under the row. The owner moves focus into the
 * form on open and back to `actionRef` on close.
 */
export default function ExpandRow({ label, status, actionLabel, open = false, onToggle, actionDisabled, actionRef, id, children }: ExpandRowProps) {
  const panelId = useId();
  return (
    <div id={id} tabIndex={id ? -1 : undefined} className="scroll-mt-6 py-4 focus:outline-none">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <p className="text-(length:--text-small) font-medium text-fg">{label}</p>
          {status}
        </div>
        {actionLabel && (
          <Button
            ref={actionRef}
            type="button"
            variant="quiet"
            size="control-sm"
            aria-expanded={open}
            aria-controls={panelId}
            disabled={actionDisabled}
            className="ms-auto disabled:opacity-40"
            onClick={onToggle}
          >
            {actionLabel}
          </Button>
        )}
      </div>
      <Collapse show={open} id={panelId}>
        {children}
      </Collapse>
    </div>
  );
}
