import { useRef, useState } from "react";

import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useTranslation } from "react-i18next";

import { statusHue } from "@/components/admin/workspace/workspaceStages";
import Button from "@/components/ui/Button";
import ConfirmDialog from "@/components/ui/ConfirmDialog";
import { calm, FADE, SETTLE } from "@/design/motion";
import type { ApplicationWithDetails } from "@/types/candidates";
import { ApplicationStatus } from "@/types/enums";

import { useAnnounce } from "../announce";
import { actionsFor, askKeyFor, errorKeyFor, firstName, isRetryable, type StatusAction } from "../jobPageUtils";
import ActionButton, { type ActionButtonHandle } from "./ActionButton";

interface Props {
  app: ApplicationWithDetails;
  /** "bar": the phone's fixed bottom bar, which has no question. */
  bar?: boolean;
  /** The bar of a candidate whose card is not in yet: shown, not pressable. */
  inert?: boolean;
  /** A declined candidate can be reopened (the job still takes candidates). */
  canReopen?: boolean;
  /** Resolves when the server accepted the move; rejects otherwise. */
  onMove: (to: ApplicationStatus) => Promise<void>;
  /**
   * Called once the confirmation has been shown. Returns true when the page is
   * moving on to another candidate, so this one keeps showing the confirmation
   * (it is about to fade out) instead of flipping to the next stage's action.
   */
  onSettled: () => boolean;
}

interface Failure {
  code: string;
  retry: () => void;
}

/**
 * The decision, pinned near the top of the candidate: where this application
 * stands, the question, one primary action (same colour at every stage) and a
 * quiet one. A press confirms on the button itself (and in a live region); a
 * failure is said right under it, and "try again" re-runs the action that
 * failed. Seam for PR 4: the call and opening-message actions join this row;
 * for PR 5: the decline reason picker replaces the dialog.
 */
export default function Verdict({ app, bar = false, inert = false, canReopen = false, onMove, onSettled }: Props) {
  const { t } = useTranslation("admin");
  const reduced = useReducedMotion();
  const [held, setHeld] = useState<ApplicationStatus | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  // Bumped when a confirmation is over, so the next stage's button mounts fresh (and is inert for a moment).
  const [gen, setGen] = useState(0);
  const [declineOpen, setDeclineOpen] = useState(false);
  const [declinePending, setDeclinePending] = useState(false);
  const announce = useAnnounce();
  const primary = useRef<ActionButtonHandle>(null);
  const quiet = useRef<ActionButtonHandle>(null);

  const shown = held ?? app.status;
  const actions = actionsFor(shown);
  // Held with `shown` like the question: the next page says the new state.
  const hue = statusHue(shown);
  const name = firstName(app.candidate.full_name);

  function press(action: StatusAction) {
    return async () => {
      setFailure(null);
      setHeld(app.status);
      try {
        await onMove(action.to);
      } catch (err) {
        setHeld(null);
        throw err;
      }
    };
  }

  function settled() {
    if (onSettled()) return;
    setHeld(null);
    setGen((n) => n + 1);
  }

  async function confirmDecline() {
    setDeclinePending(true);
    announce("");
    setFailure(null);
    try {
      await onMove(ApplicationStatus.REJECTED_BY_ADMIN);
      setDeclineOpen(false);
      announce(t("admin:jobPage.actions.declineDone"));
      onSettled();
    } catch (err) {
      setDeclineOpen(false);
      setFailure({ code: errorKeyFor(err), retry: () => void confirmDecline() });
    } finally {
      setDeclinePending(false);
    }
  }

  function renderAction(action: StatusAction, variant: "primary" | "quiet") {
    const handle = variant === "primary" ? primary : quiet;
    return (
      <ActionButton
        key={`${action.key}-${gen}`}
        ref={handle}
        label={t(`admin:jobPage.actions.${action.key}`)}
        doneLabel={t(`admin:jobPage.actions.${action.key}Done`)}
        variant={variant}
        onPress={press(action)}
        onSettled={settled}
        onFailed={(err) =>
          setFailure({ code: errorKeyFor(err), retry: () => handle.current?.press() })
        }
      />
    );
  }

  const reopen = canReopen ? actions.reopen : undefined;
  const hasActions = actions.primary || actions.companyDrop || actions.canDecline || reopen;
  return (
    <div
      inert={inert}
      className={
        bar
          ? "fixed inset-x-0 bottom-0 z-30 bg-void px-4 pb-3 pt-3 shadow-admin-bar"
          : "sticky top-0 z-10 -mx-4 bg-surface px-4 py-3.5"
      }
    >
      <div className={bar ? "" : "flex flex-wrap items-center gap-x-4 gap-y-3"}>
        {!bar && (
          <div className="grid min-w-0 gap-px">
            <span className={`relative inline-grid h-lh overflow-hidden text-small font-medium ${hue.text}`}>
              <AnimatePresence initial={false} mode="popLayout">
                <motion.span
                  key={shown}
                  initial={{ y: reduced ? 0 : "100%", opacity: 0 }}
                  animate={{ y: 0, opacity: 1 }}
                  exit={{ y: reduced ? 0 : "-100%", opacity: 0 }}
                  transition={reduced ? FADE : calm(0.28)}
                >
                  {t(`admin:jobPage.state.${shown}`)}
                </motion.span>
              </AnimatePresence>
            </span>
            <p className="text-xl font-semibold leading-snug text-fg">
              {t(`admin:jobPage.ask.${askKeyFor(shown)}`, { first: name })}
            </p>
          </div>
        )}
        {hasActions && (
          <div className={`flex items-center gap-2 ${bar ? "" : "ms-auto"}`}>
            {actions.primary && renderAction(actions.primary, "primary")}
            {actions.companyDrop && renderAction(actions.companyDrop, "quiet")}
            {reopen && renderAction(reopen, "quiet")}
            <AnimatePresence initial={false}>
              {actions.canDecline && held == null && (
                <motion.span key="decline" exit={{ opacity: 0 }} transition={FADE} className="inline-flex">
                  <Button type="button" variant="quiet" size="control" onClick={() => setDeclineOpen(true)}>
                    {t("admin:jobPage.actions.decline")}
                  </Button>
                </motion.span>
              )}
            </AnimatePresence>
          </div>
        )}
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
            <p role="alert" className="flex flex-wrap items-center justify-end gap-x-3 pt-2 text-body text-fg">
              <span>{t(`admin:jobPage.errors.${failure.code}`)}</span>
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
        open={declineOpen}
        onOpenChange={(o) => !declinePending && setDeclineOpen(o)}
        title={t("admin:jobPage.decline.title")}
        message={t("admin:jobPage.decline.message", { name: app.candidate.full_name })}
        confirmLabel={t("admin:jobPage.decline.confirm")}
        cancelLabel={t("admin:jobPage.decline.cancel")}
        variant="destructive"
        isPending={declinePending}
        onConfirm={confirmDecline}
      />
    </div>
  );
}
