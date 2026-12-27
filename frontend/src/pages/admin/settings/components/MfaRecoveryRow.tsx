import { useRef, useState } from "react";

import { flushSync } from "react-dom";
import { useTranslation } from "react-i18next";

import ExpandRow from "@/components/admin/patterns/ExpandRow";
import Icon from "@/components/ui/Icon";

import { isLowCodes } from "../recoveryUtils";
import RecoveryRegeneratePanel from "./RecoveryRegeneratePanel";

interface Props {
  id: string;
  /** Unused codes the server reported; null until known. */
  remaining: number | null;
  regenerate: (code: string) => Promise<string[]>;
}

/**
 * Recovery codes as one row of the security tab: how many codes are left and a quiet "create new
 * codes". Acting on it opens the code field under the row; cancel or "שמרתי" closes it and returns
 * focus to the row's button.
 */
export default function MfaRecoveryRow({ id, remaining: loaded, regenerate }: Props) {
  const { t } = useTranslation("admin");
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  // After a new set, the count is the new set's size; until then, what the server said.
  const [issued, setIssued] = useState<number | null>(null);
  const remaining = issued ?? loaded;
  // New codes are on screen: the old set is already revoked, so nothing may close the row until "שמרתי".
  const [showingCodes, setShowingCodes] = useState(false);
  const isLow = isLowCodes(remaining);

  function close() {
    // Flushed first: the button is disabled while codes are shown, and a disabled one takes no focus.
    flushSync(() => {
      setOpen(false);
      setShowingCodes(false);
    });
    trigger.current?.focus();
  }

  const status =
    remaining === null ? undefined : (
      <p
        className={`mt-0.5 flex items-center gap-1.5 text-(length:--text-small) ${isLow ? "text-warning" : "text-fg-muted"}`}
        data-testid="recovery-remaining"
      >
        {isLow && <Icon name="alert" size="sm" />}
        <span>
          {remaining === 0 ? t("admin:mfa.recovery.none") : t("admin:mfa.recovery.remaining", { count: remaining })}
          {isLow && `. ${t("admin:mfa.recovery.low")}`}
        </span>
      </p>
    );

  return (
    <ExpandRow
      id={id}
      label={t("admin:mfa.recovery.title")}
      status={status}
      actionLabel={t("admin:mfa.recovery.create")}
      open={open}
      onToggle={() => (open ? close() : setOpen(true))}
      actionDisabled={showingCodes}
      actionRef={trigger}
    >
      <RecoveryRegeneratePanel id={id} regenerate={regenerate} onIssued={(count) => {
          setIssued(count);
          setShowingCodes(true);
        }} onClose={close} />
    </ExpandRow>
  );
}
