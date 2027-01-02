import { useRef, useState } from "react";

import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useTranslation } from "react-i18next";

import Button from "@/components/ui/Button";
import { FADE, SETTLE } from "@/design/motion";
import type { JobAdminDetail, JobRead } from "@/types/jobs";
import { formatDateLong } from "@/utils/formatDate";

import { approvalErrorKeyFor, isRetryable } from "../jobPageUtils";
import ActionButton, { type ActionButtonHandle } from "./ActionButton";

/**
 * A closed job says so at the top of its page, above the columns, as a job waiting for approval
 * does: since when it is closed, that it is off the site, and "פרסום מחדש" to put it back. The
 * press confirms on its own button (like approving), then the page takes the published job. The
 * candidates the close moved to "המשרה נסגרה" stay there: republishing does not reopen them.
 * Only a job that was on the site when it closed (`can_republish`) offers it: a company's job
 * rejected or closed while it waited goes live only through approval, which emails the company.
 * `onShowJob` (wide, with a candidate open) brings the job's details back to the desk.
 */
export default function ClosedJob({
  job,
  onRepublish,
  onRepublished,
  onShowJob,
}: {
  job: JobAdminDetail;
  onRepublish: () => Promise<JobRead>;
  onRepublished: (job: JobRead) => void;
  onShowJob?: () => void;
}) {
  const { t } = useTranslation("admin");
  const reduced = useReducedMotion();
  const button = useRef<ActionButtonHandle>(null);
  const published = useRef<JobRead | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  async function press() {
    setFailure(null);
    published.current = await onRepublish();
  }

  return (
    <section
      aria-labelledby="closed-job-title"
      className="rounded-container bg-surface-row px-4 py-3.5 wide:px-5"
    >
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <div className="min-w-0 flex-1 basis-64">
          <h2 id="closed-job-title" className="text-lead font-semibold text-fg">
            {t("admin:jobPage.closed.title")}
          </h2>
          <p className="mt-0.5 max-w-[62ch] text-body text-fg-muted">
            {job.closed_at
              ? `${t("admin:jobPage.closed.since", { date: formatDateLong(job.closed_at) })} `
              : ""}
            {t(
              job.can_republish
                ? "admin:jobPage.closed.body"
                : "admin:jobPage.closed.bodyNeverLive",
            )}
          </p>
        </div>
        <div className="flex min-h-[46px] flex-wrap items-center gap-2">
          {onShowJob && (
            <Button type="button" variant="quiet" size="control" onClick={onShowJob}>
              {t("admin:jobPage.closed.showJob")}
            </Button>
          )}
          {job.can_republish && (
            <ActionButton
              ref={button}
              label={t("admin:jobPage.closed.republish")}
              doneLabel={t("admin:jobPage.closed.republishDone")}
              onPress={press}
              onSettled={() => {
                if (published.current) onRepublished(published.current);
              }}
              onFailed={(err) => setFailure(approvalErrorKeyFor(err))}
            />
          )}
        </div>
      </div>
      <AnimatePresence initial={false}>
        {failure && (
          <motion.div
            key="error"
            initial={reduced ? { opacity: 0 } : { height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={reduced ? FADE : SETTLE}
            className="overflow-hidden"
          >
            <p
              role="alert"
              className="flex flex-wrap items-center justify-end gap-x-3 pt-2 text-body text-fg"
            >
              <span>{t(`admin:jobPage.closed.errors.${failure}`)}</span>
              {isRetryable(failure) && (
                <Button
                  type="button"
                  variant="link"
                  size="control-sm"
                  onClick={() => button.current?.press()}
                >
                  {t("admin:jobPage.errors.retry")}
                </Button>
              )}
            </p>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}
