import { motion, useReducedMotion } from "motion/react";
import { useTranslation } from "react-i18next";

import Button from "@/components/ui/Button";
import { FADE, SETTLE } from "@/design/motion";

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
      className="mt-1.5 flex flex-wrap items-center justify-between gap-3 rounded-sm bg-wash-hover px-4 py-3"
    >
      <p className="min-w-0 text-body text-fg">
        {target.kind === "job" ? t("admin:jobPage.next.nextJob", { title: target.title }) : t("admin:jobPage.next.allDone")}
      </p>
      {target.kind === "job" && (
        <Button type="button" variant="outline" size="control-sm" onClick={target.onGo}>
          {t("admin:jobPage.next.go")}
        </Button>
      )}
    </motion.div>
  );
}
