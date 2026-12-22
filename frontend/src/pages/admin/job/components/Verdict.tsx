import { useRef, useState } from "react";

import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useTranslation } from "react-i18next";

import ConfirmDialog from "@/components/ui/ConfirmDialog";
import type { ApplicationWithDetails } from "@/types/candidates";
import { ApplicationStatus } from "@/types/enums";

import { calm } from "../jobMotion";
import { actionsFor, askKeyFor, errorKeyFor, firstName, type StatusAction } from "../jobPageUtils";
import { hueOf, stageOf } from "../jobStages";
import ActionButton, { type ActionButtonHandle } from "./ActionButton";

interface Props {
  app: ApplicationWithDetails;
  /** "bar": the phone's fixed bottom bar, which has no question. */
  bar?: boolean;
  /** Resolves when the server accepted the move; rejects otherwise. */
  onMove: (to: ApplicationStatus) => Promise<void>;
  /** Called once the confirmation has been shown. */
  onSettled: () => void;
}

/**
 * The decision, pinned near the top of the candidate: where this application
 * stands, the question, one primary action (same colour at every stage) and a
 * quiet one. A press confirms on the button itself; a failure is said right
 * under it, with a retry. Seam for PR 4: the call and opening-message actions
 * join this row; for PR 5: the decline reason picker replaces the dialog.
 */
export default function Verdict({ app, bar = false, onMove, onSettled }: Props) {
  const { t } = useTranslation("admin");
  const reduced = useReducedMotion();
  const [held, setHeld] = useState<ApplicationStatus | null>(null);
  const [errorKey, setErrorKey] = useState<string | null>(null);
  // Bumped when a confirmation is over, so the next stage's button mounts fresh (and is inert for a moment).
  const [gen, setGen] = useState(0);
  const [declineOpen, setDeclineOpen] = useState(false);
  const [declinePending, setDeclinePending] = useState(false);
  const retry = useRef<ActionButtonHandle>(null);

  const shown = held ?? app.status;
  const actions = actionsFor(shown);
  const hue = hueOf(stageOf(app.status));
  const name = firstName(app.candidate.full_name);

  function press(action: StatusAction) {
    return async () => {
      setErrorKey(null);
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
    setHeld(null);
    setGen((n) => n + 1);
    onSettled();
  }

  async function confirmDecline() {
    setDeclinePending(true);
    setErrorKey(null);
    try {
      await onMove(ApplicationStatus.REJECTED_BY_ADMIN);
      setDeclineOpen(false);
      onSettled();
    } catch (err) {
      setDeclineOpen(false);
      setErrorKey(errorKeyFor(err));
    } finally {
      setDeclinePending(false);
    }
  }

  function renderAction(action: StatusAction, variant: "primary" | "quiet") {
    return (
      <ActionButton
        key={`${action.key}-${gen}`}
        ref={variant === "primary" ? retry : undefined}
        label={t(`admin:jobPage.actions.${action.key}`)}
        doneLabel={t(`admin:jobPage.actions.${action.key}Done`)}
        variant={variant}
        onPress={press(action)}
        onSettled={settled}
        onFailed={(err) => setErrorKey(errorKeyFor(err))}
      />
    );
  }

  const hasActions = actions.primary || actions.companyDrop || actions.canDecline;
  return (
    <div
      className={
        bar
          ? "fixed inset-x-0 bottom-0 z-30 bg-void px-4 pb-3 pt-3 shadow-[0_-12px_30px_-10px_rgba(0,0,0,0.6)]"
          : "sticky top-0 z-10 -mx-4 bg-admin-page px-4 py-3.5"
      }
    >
      <div className={bar ? "" : "flex flex-wrap items-center gap-x-4 gap-y-3"}>
        {!bar && (
          <div className="grid min-w-0 gap-px">
            <span className={`relative inline-grid h-5 overflow-hidden text-[13.5px] font-medium ${hue.text}`}>
              <AnimatePresence initial={false} mode="popLayout">
                <motion.span
                  key={app.status}
                  initial={{ y: reduced ? 0 : "100%", opacity: 0 }}
                  animate={{ y: 0, opacity: 1 }}
                  exit={{ y: reduced ? 0 : "-100%", opacity: 0 }}
                  transition={reduced ? { duration: 0.12 } : calm(0.28)}
                >
                  {t(`admin:jobPage.state.${app.status}`)}
                </motion.span>
              </AnimatePresence>
            </span>
            <p className="text-xl font-semibold leading-snug text-admin-text">
              {t(`admin:jobPage.ask.${askKeyFor(shown)}`, { first: name })}
            </p>
          </div>
        )}
        {hasActions && (
          <div className={`flex items-center gap-2 ${bar ? "" : "ms-auto"}`}>
            {actions.primary && renderAction(actions.primary, "primary")}
            {actions.companyDrop && renderAction(actions.companyDrop, "quiet")}
            <AnimatePresence initial={false}>
              {actions.canDecline && held == null && (
                <motion.span
                  key="decline"
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.12 }}
                  className="inline-flex"
                >
                  <button
                    type="button"
                    onClick={() => setDeclineOpen(true)}
                    className="inline-flex h-[46px] items-center rounded-sm px-4 text-[15px] text-admin-muted outline-offset-2 transition-colors hover:bg-white/6 hover:text-admin-text"
                  >
                    {t("admin:jobPage.actions.decline")}
                  </button>
                </motion.span>
              )}
            </AnimatePresence>
          </div>
        )}
      </div>
      <AnimatePresence initial={false}>
        {errorKey && (
          <motion.div
            key="error"
            initial={reduced ? { opacity: 0 } : { height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={reduced ? { duration: 0.12 } : calm(0.26)}
            className="overflow-hidden"
          >
            <p role="alert" className="flex flex-wrap items-center justify-end gap-x-3 pt-2 text-[15px] text-admin-text">
              <span>{t(`admin:jobPage.errors.${errorKey}`)}</span>
              <button
                type="button"
                className="h-10 rounded-sm px-3 text-admin-text underline decoration-white/30 underline-offset-4 hover:bg-white/6"
                onClick={() => retry.current?.press()}
              >
                {t("admin:jobPage.errors.retry")}
              </button>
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
        variant="danger"
        isPending={declinePending}
        onConfirm={confirmDecline}
      />
    </div>
  );
}
