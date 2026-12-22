import { motion, useReducedMotion } from "motion/react";
import { useTranslation } from "react-i18next";

import { FADE, SETTLE } from "@/components/admin/workspace/adminMotion";
import Button from "@/components/ui/Button";

export type NextOfferTarget = { kind: "job"; title: string; onGo: () => void } | { kind: "done" };

/**
 * Shown when the stage has nobody left after an action: the next job with new
 * candidates, or the word that everything is handled. (While the stage still
 * has people the page moves on by itself.)
 */
export default function NextOffer({ target }: { target: NextOfferTarget }) {
  const { t } = useTranslation("admin");
  const reduced = useReducedMotion();
  return (
    <motion.div
      initial={reduced ? { opacity: 0 } : { opacity: 0, y: -4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={reduced ? FADE : SETTLE}
      className="mt-1.5 flex flex-wrap items-center justify-between gap-3 rounded-sm bg-white/5 px-4 py-3"
    >
      <p className="min-w-0 text-[15.5px] text-admin-text">
        {target.kind === "job" ? t("admin:jobPage.next.nextJob", { title: target.title }) : t("admin:jobPage.next.allDone")}
      </p>
      {target.kind === "job" && (
        <Button type="button" variant="admin-outline" size="admin-sm" onClick={target.onGo}>
          {t("admin:jobPage.next.go")}
        </Button>
      )}
    </motion.div>
  );
}
