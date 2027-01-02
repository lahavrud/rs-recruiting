import { useEffect, useRef } from "react";

import { motion, useReducedMotion } from "motion/react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";

import { isOpenJob, newCount } from "@/components/admin/workspace/jobCounts";
import { stageByKey } from "@/components/admin/workspace/workspaceStages";
import CompanyName from "@/components/ui/CompanyName";
import { interactiveRow } from "@/components/ui/interaction";
import { calm, FADE } from "@/design/motion";
import type { JobApplicationCounts } from "@/types/jobs";

const NEW_HUE = stageByKey("new").hue;

/**
 * A popover under the job title: the other open jobs, with how many new
 * candidates wait in each. Focus moves to the first job when it opens; it
 * closes on Escape (focus back to the title), on an outside press and on pick.
 */
export default function JobSwitcher({
  jobs,
  currentId,
  onClose,
  anchorRef,
}: {
  jobs: JobApplicationCounts[];
  currentId: number;
  onClose: () => void;
  anchorRef: React.RefObject<HTMLElement | null>;
}) {
  const { t } = useTranslation("admin");
  const reduced = useReducedMotion();
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    box.current?.querySelector<HTMLElement>("a")?.focus();
    function onDown(e: PointerEvent) {
      const target = e.target as Node;
      if (!box.current?.contains(target) && !anchorRef.current?.contains(target)) onClose();
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        onClose();
        anchorRef.current?.focus();
      }
    }
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [onClose, anchorRef]);

  const open = jobs.filter((j) => isOpenJob(j) && j.job_id !== currentId);
  return (
    <motion.div
      ref={box}
      role="dialog"
      aria-label={t("admin:jobPage.switcherLabel")}
      initial={reduced ? { opacity: 0 } : { opacity: 0, y: -4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={reduced ? FADE : calm(0.22)}
      className="absolute inset-x-0 top-full z-30 mt-1 max-h-[60vh] overflow-y-auto rounded-sm bg-surface-row p-1.5 shadow-admin-pop max-wide:fixed max-wide:inset-x-3 max-wide:top-16"
    >
      {open.length === 0 ? (
        <p className="px-3 py-3 text-body text-fg-muted">{t("admin:jobPage.switcherNone")}</p>
      ) : (
        <ul>
          {open.map((j) => (
            <li key={j.job_id}>
              <Link
                to={`/admin/jobs/${j.job_id}`}
                onClick={onClose}
                className={`flex min-h-12 items-center justify-between gap-3 rounded-sm px-3 py-2 ${interactiveRow}`}
              >
                <span className="min-w-0">
                  <span className="block truncate text-body text-fg">
                    <span dir="auto">{j.title}</span>
                  </span>
                  <span className="block truncate text-small">
                    <CompanyName name={j.company_name} surface="raised" />
                  </span>
                </span>
                {newCount(j) > 0 && (
                  <span className={`shrink-0 text-small ${NEW_HUE.text}`}>
                    {t("admin:jobPage.switcherNew", { count: newCount(j) })}
                  </span>
                )}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </motion.div>
  );
}
