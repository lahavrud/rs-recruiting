import { useEffect, useRef, useState } from "react";

import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useTranslation } from "react-i18next";

import { CHECK_DRAW, FADE, HOLD_MS, SETTLE } from "@/components/admin/workspace/adminMotion";
import Button from "@/components/ui/Button";
import ConfirmDialog from "@/components/ui/ConfirmDialog";
import { approveJob, rejectJob } from "@/services/adminJobs";
import { JobStatus } from "@/types/enums";
import type { JobRead } from "@/types/jobs";

import { useAnnounce } from "../announce";
import { approvalErrorKeyFor, isRetryable } from "../jobPageUtils";
import ActionButton, { type ActionButtonHandle } from "./ActionButton";

interface Failure {
  code: string;
  retry: () => void;
}

/**
 * The approval of a job a company posted: shown at the top of the job page
 * while the job waits. Approving publishes it, rejecting closes it; both go
 * through the existing endpoints, which email the company when it has an
 * account. Approve confirms on its own button; reject asks first, then the
 * bar says it was done before it leaves. A failure is said right under the
 * actions, with "try again" when trying again can help.
 */
export default function PendingApproval({ job, onDecided }: { job: JobRead; onDecided: (job: JobRead) => void }) {
  const { t } = useTranslation("admin");
  const reduced = useReducedMotion();
  const announce = useAnnounce();
  const approve = useRef<ActionButtonHandle>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectPending, setRejectPending] = useState(false);
  const [rejected, setRejected] = useState(false);
  // While an approval is in flight or confirming, reject is not offered.
  const [approving, setApproving] = useState(false);
  const approved = useRef<JobRead | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  async function pressApprove() {
    setFailure(null);
    setApproving(true);
    approved.current = await approveJob(job.id);
  }

  async function confirmReject() {
    setRejectPending(true);
    setFailure(null);
    announce("");
    try {
      await rejectJob(job.id);
      setRejectOpen(false);
      setRejected(true);
      announce(t("admin:jobPage.approval.rejectDone"));
      timer.current = setTimeout(() => onDecided({ ...job, status: JobStatus.CLOSED }), HOLD_MS);
    } catch (err) {
      setRejectOpen(false);
      setFailure({ code: approvalErrorKeyFor(err), retry: () => setRejectOpen(true) });
    } finally {
      setRejectPending(false);
    }
  }

  return (
    <section
      aria-labelledby="pending-approval-title"
      className="rounded-container bg-admin-row px-4 py-3.5 wide:px-5"
    >
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <div className="min-w-0 flex-1 basis-64">
          <h2 id="pending-approval-title" className="text-[16px] font-semibold text-admin-text">
            {t("admin:jobPage.approval.title")}
          </h2>
          <p className="mt-0.5 text-[15px] text-admin-muted">{t("admin:jobPage.approval.body")}</p>
        </div>
        <div className="flex min-h-[46px] items-center gap-2">
          {rejected ? (
            <p className="inline-flex items-center gap-2 px-3 text-[15px] font-medium text-admin-text">
              {t("admin:jobPage.approval.rejectDone")}
              <svg viewBox="0 0 18 18" aria-hidden="true" className="size-[17px] fill-none stroke-current stroke-[2.2]" strokeLinecap="round" strokeLinejoin="round">
                <motion.path
                  d="M3.5 9.5l3.5 3.5 7.5-8"
                  initial={{ pathLength: reduced ? 1 : 0 }}
                  animate={{ pathLength: 1 }}
                  transition={reduced ? { duration: 0 } : CHECK_DRAW}
                />
              </svg>
            </p>
          ) : (
            <>
              <ActionButton
                ref={approve}
                label={t("admin:jobPage.approval.approve")}
                doneLabel={t("admin:jobPage.approval.approveDone")}
                onPress={pressApprove}
                onSettled={() => {
                  if (approved.current) onDecided(approved.current);
                }}
                onFailed={(err) => {
                  setApproving(false);
                  setFailure({ code: approvalErrorKeyFor(err), retry: () => approve.current?.press() });
                }}
              />
              <AnimatePresence initial={false}>
                {!approving && (
                  <motion.span key="reject" exit={{ opacity: 0 }} transition={FADE} className="inline-flex">
                    <Button type="button" variant="quiet" size="control" onClick={() => setRejectOpen(true)}>
                      {t("admin:jobPage.approval.reject")}
                    </Button>
                  </motion.span>
                )}
              </AnimatePresence>
            </>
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
            <p role="alert" className="flex flex-wrap items-center justify-end gap-x-3 pt-2 text-[15px] text-admin-text">
              <span>{t(`admin:jobPage.approval.errors.${failure.code}`)}</span>
              {isRetryable(failure.code) && (
                <Button type="button" variant="link" size="control-sm" onClick={failure.retry}>
                  {t("admin:jobPage.errors.retry")}
                </Button>
              )}
            </p>
          </motion.div>
        )}
      </AnimatePresence>
      <ConfirmDialog
        open={rejectOpen}
        onOpenChange={(o) => !rejectPending && setRejectOpen(o)}
        title={t("admin:jobPage.approval.rejectTitle")}
        message={t("admin:jobPage.approval.rejectMessage")}
        confirmLabel={t("admin:jobPage.approval.rejectConfirm")}
        cancelLabel={t("admin:jobPage.approval.cancel")}
        variant="danger"
        isPending={rejectPending}
        onConfirm={confirmReject}
      />
    </section>
  );
}
