import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useTranslation } from "react-i18next";

import { FADE, SETTLE } from "@/components/admin/workspace/adminMotion";
import Button from "@/components/ui/Button";

import { isNoteRetryable } from "../notesUtils";

interface Props {
  /** i18n key under `jobPage.notes.errors`; null hides the line. */
  code: string | null;
  onRetry: () => void;
  /**
   * What the message is about (the composer, the note): brought into view once
   * the line has opened, since a message under the fold is a failure nobody sees.
   */
  scrollTarget: () => HTMLElement | null;
}

/** A failed note change, said right under it, with "נסו שוב" when trying again can help. */
export default function NoteFailure({ code, onRetry, scrollTarget }: Props) {
  const { t } = useTranslation("admin");
  const reduced = useReducedMotion();
  return (
    <AnimatePresence initial={false}>
      {code && (
        <motion.div
          key="failure"
          initial={reduced ? { opacity: 0 } : { height: 0, opacity: 0 }}
          animate={{ height: "auto", opacity: 1 }}
          exit={{ height: 0, opacity: 0 }}
          transition={reduced ? FADE : SETTLE}
          onAnimationComplete={(def) => {
            if ((def as { opacity?: number }).opacity === 1) {
              scrollTarget()?.scrollIntoView({ block: "nearest", behavior: reduced ? "auto" : "smooth" });
            }
          }}
          className="overflow-hidden"
        >
          <p role="alert" className="flex flex-wrap items-center gap-x-3 pt-2 text-[15px] text-admin-text">
            <span>{t(`admin:jobPage.notes.errors.${code}`)}</span>
            {isNoteRetryable(code) && (
              <Button type="button" variant="link" size="control-sm" onClick={onRetry}>
                {t("admin:jobPage.notes.errors.retry")}
              </Button>
            )}
          </p>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
