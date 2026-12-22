import { useEffect } from "react";

import { motion, useReducedMotion } from "motion/react";
import { useTranslation } from "react-i18next";

import { UNDO_MS, calm } from "../jobMotion";

/**
 * "Approved for a call: <name> · Undo". The one toast on this page: the
 * change it undoes may already be off screen (the page moved on to the next
 * candidate). Sits above the phone's bottom bar.
 */
export default function UndoToast({
  name,
  onUndo,
  onExpire,
}: {
  name: string;
  onUndo: () => void;
  onExpire: () => void;
}) {
  const { t } = useTranslation("admin");
  const reduced = useReducedMotion();
  useEffect(() => {
    const id = setTimeout(onExpire, UNDO_MS);
    return () => clearTimeout(id);
  }, [onExpire]);
  return (
    <motion.div
      role="status"
      initial={reduced ? { opacity: 0 } : { opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0 }}
      transition={reduced ? { duration: 0.12 } : calm(0.28)}
      className="fixed bottom-24 start-4 z-50 flex max-w-[calc(100vw-2rem)] items-center gap-3 rounded-sm bg-admin-row py-1.5 ps-4 pe-1.5 shadow-[0_16px_40px_-12px_rgba(0,0,0,0.8)] min-[900px]:bottom-6 min-[900px]:start-6"
    >
      <span className="min-w-0 text-[15.5px] text-admin-text">{t("admin:jobPage.undo.approved", { name })}</span>
      <button
        type="button"
        onClick={onUndo}
        className="h-10 shrink-0 rounded-sm px-4 text-[15px] font-medium text-admin-text underline decoration-white/30 underline-offset-4 hover:bg-white/8"
      >
        {t("admin:jobPage.undo.action")}
      </button>
    </motion.div>
  );
}
