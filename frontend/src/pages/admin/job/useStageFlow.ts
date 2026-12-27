import { startTransition, useCallback, useEffect, useRef, useState } from "react";

import axios from "axios";
import { useReducedMotion } from "motion/react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";

import { nextJobWithNew } from "@/components/admin/workspace/jobCounts";
import { stageOf, type JobStageKey } from "@/components/admin/workspace/workspaceStages";
import { UNDO_MS } from "@/contexts/toastContext";
import { useToast } from "@/hooks/useToast";
import { getApplication, updateApplicationStatus } from "@/services/adminApplications";
import type { ApplicationWithDetails } from "@/types/candidates";
import { ApplicationStatus } from "@/types/enums";
import type { JobApplicationCounts } from "@/types/jobs";
import { formatTimeAgo } from "@/utils/formatDate";

import { REST_MS, TRAVEL_MS } from "./jobChoreography";
import { applicationsOfStage, errorKeyFor, nextAfter, resumeOf } from "./jobPageUtils";
import { prefetchResume } from "./resumeCache";

import type { NextOfferTarget } from "./components/NextOffer";
import type { Arriving } from "./components/StageColumn";

interface Pending {
  fromId: number;
  next: ApplicationWithDetails | null;
  /** A reopen: the page follows the candidate to this stage instead of moving on. */
  follow?: JobStageKey;
}

/** How a move goes out. `notify` is the decline step's choice: false declines without the email. */
export interface MoveOptions {
  notify?: boolean;
}

/** An action that can be taken back for a while ("approved for a call: <name>", "Undo"). */
export interface UndoSpec {
  appId: number;
  /** i18n key, with `{{name}}`. */
  messageKey: string;
  name: string;
  /** The status to restore, and the one the application must still be in for that to be safe. */
  previous: ApplicationStatus;
  applied: ApplicationStatus;
  /** How long the toast stays. */
  durationMs?: number;
}

interface Args {
  jobId: number;
  items: ApplicationWithDetails[];
  updateItem: (predicate: (a: ApplicationWithDetails) => boolean, next: (prev: ApplicationWithDetails) => ApplicationWithDetails) => void;
  stage: JobStageKey;
  /** The candidate whose page is open now. */
  openId: number | null;
  isWide: boolean;
  allJobs: JobApplicationCounts[] | null;
  reloadCounts: () => void;
  /** Put a candidate (and their stage) in the URL, replacing the entry. */
  show: (id: number, stage: JobStageKey) => void;
  /** Where a candidate's row is on screen now (null when it is not shown). The column owns the DOM. */
  measureRow: (id: number) => Arriving["fromRect"] | null;
}

/**
 * The move / settle / undo state machine of the job page: pressing an action,
 * the name travelling to its stage, the confirmation hold, moving on to the
 * next candidate (only if the admin is still on this one), the offer when the
 * stage is empty, and undo that refuses to overwrite a later change. PR 4's
 * actions (contact) go through `move` and `offerUndo`. A reopen (out of
 * "closed") and a decline from the decline step are guarded by
 * `expected_status`; the decline carries the admin's email choice. A reopen
 * offers its undo and keeps the admin on the candidate, now in their new stage.
 */
export function useStageFlow({ jobId, items, updateItem, stage, openId, isWide, allJobs, reloadCounts, show, measureRow }: Args) {
  const { t } = useTranslation("admin");
  const toast = useToast();
  const navigate = useNavigate();
  const reduced = useReducedMotion();

  const [arriving, setArriving] = useState<Arriving | null>(null);
  const [offer, setOffer] = useState<{ forId: number; target: NextOfferTarget } | null>(null);
  const [focus, setFocus] = useState<{ id: number; nonce: number } | null>(null);
  const pending = useRef<Pending | null>(null);
  const arrivalTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const undoToast = useRef<{ toastId: number; appId: number } | null>(null);

  // Callbacks that outlive a render read the latest values from here.
  const live = useRef({ items, openId, stage, allJobs, show, measureRow });
  useEffect(() => {
    live.current = { items, openId, stage, allJobs, show, measureRow };
  });
  useEffect(
    () => () => {
      if (arrivalTimer.current) clearTimeout(arrivalTimer.current);
    },
    [],
  );

  const dismissUndo = useCallback(
    (appId?: number) => {
      const u = undoToast.current;
      if (u && (appId == null || u.appId === appId)) {
        toast.dismiss(u.toastId);
        undoToast.current = null;
      }
    },
    [toast],
  );

  /** The admin picked someone (or a stage) themselves: whatever was about to happen no longer applies. */
  const reset = useCallback(() => {
    pending.current = null;
    setOffer(null);
    setFocus(null);
  }, []);

  async function undo(u: UndoSpec) {
    pending.current = null;
    try {
      // An undo only takes a move back: whatever the restored status sends (a decline's email) went out the first time.
      const res = await updateApplicationStatus(u.appId, {
        status: u.previous,
        expected_status: u.applied,
        notify_candidate: false,
      });
      // One commit for the row and the stage: the router renders a navigation as a
      // transition, so an urgent item update alone painted the stage it leaves
      // open and empty for a few frames before the switch.
      startTransition(() => {
        updateItem(
          (a) => a.id === u.appId,
          (prev) => ({ ...prev, status: res.status, updated_at: res.updated_at, decline_emailed_at: res.decline_emailed_at }),
        );
        setArriving(null);
        live.current.show(u.appId, stageOf(u.previous));
      });
      reloadCounts();
    } catch (err) {
      const conflict = axios.isAxiosError(err) && err.response?.status === 409;
      // Changed since the move it would undo: show what it is now.
      if (conflict) void refreshOne(u.appId);
      reloadCounts();
      if (conflict) toast.info(t("admin:jobPage.undo.conflict"));
      else toast.error(t("admin:jobPage.undo.failed"));
    }
  }

  const offerUndo = (u: UndoSpec) => {
    dismissUndo();
    const toastId = toast.info(t(u.messageKey, { name: u.name }), u.durationMs ?? UNDO_MS, {
      label: t("admin:jobPage.undo.action"),
      onClick: () => void undo(u),
    });
    undoToast.current = { toastId, appId: u.appId };
  };

  async function refreshOne(appId: number) {
    try {
      const fresh = await getApplication(appId);
      updateItem(
        (a) => a.id === appId,
        (prev) => ({ ...prev, ...fresh }),
      );
      reloadCounts();
    } catch {
      // Offline or failing: the page keeps what it had, and a reload shows the rest.
    }
  }

  async function move(app: ApplicationWithDetails, to: ApplicationStatus, { notify }: MoveOptions = {}) {
    const before = applicationsOfStage(live.current.items, stageOf(app.status));
    const previous = app.status;
    const reopening = stageOf(previous) === "closed";
    // A reopen, or a decline with the admin's email choice, applies only to the status the admin is
    // looking at (409 if it changed meanwhile). The server honours `notify_candidate` only with it.
    const body =
      notify !== undefined
        ? { status: to, expected_status: previous, notify_candidate: notify }
        : reopening
          ? { status: to, expected_status: previous }
          : { status: to };
    let res;
    try {
      res = await updateApplicationStatus(app.id, body);
    } catch (err) {
      // Changed meanwhile (409): show what it is now, so the page stops offering a move from a stale status.
      if (errorKeyFor(err) === "changed") void refreshOne(app.id);
      throw err;
    }
    // Moving the same application again retires its undo.
    dismissUndo(app.id);
    const toStage = stageOf(res.status);
    const next = reopening ? null : nextAfter(before, app.id);
    pending.current = { fromId: app.id, next, follow: reopening ? toStage : undefined };
    prefetchResume(next ? resumeOf(next) : null);

    // No flight for a reopen: the page follows the candidate into the new stage
    // after the hold, so a row landing there would fold shut with the source
    // column and then open again with the follow (three moves in ~1.1 s). The
    // stage changes once, when the page follows.
    const box =
      isWide && !reduced && !reopening && toStage !== live.current.stage ? live.current.measureRow(app.id) : null;
    if (box) {
      setArriving({
        id: app.id,
        name: app.candidate.full_name,
        ago: formatTimeAgo(app.created_at),
        from: stageOf(previous),
        fromIndex: before.findIndex((a) => a.id === app.id),
        fromRect: box,
        to: toStage,
      });
      if (arrivalTimer.current) clearTimeout(arrivalTimer.current);
      arrivalTimer.current = setTimeout(() => setArriving(null), TRAVEL_MS + REST_MS);
    }
    updateItem(
      (a) => a.id === app.id,
      (prev) => ({ ...prev, status: res.status, updated_at: res.updated_at, decline_emailed_at: res.decline_emailed_at }),
    );
    reloadCounts();
    const undoKey = reopening
      ? "admin:jobPage.undo.reopened"
      : previous === ApplicationStatus.PENDING_ADMIN_REVIEW && to === ApplicationStatus.PENDING_CONTACT
        ? "admin:jobPage.undo.approved"
        : null;
    if (undoKey) {
      offerUndo({ appId: app.id, messageKey: undoKey, name: app.candidate.full_name, previous, applied: res.status });
    }
  }

  /**
   * After the confirmation: on to the next candidate in the stage, with nobody
   * left the offer of the next job with new candidates; after a reopen, the
   * same candidate in their new stage. Only if the admin is still on this
   * candidate. Returns true when the page moved to someone else.
   */
  function settled(app: ApplicationWithDetails): boolean {
    const p = pending.current;
    pending.current = null;
    if (!p || p.fromId !== app.id || live.current.openId !== app.id) return false;
    if (p.follow) {
      setOffer(null);
      live.current.show(app.id, p.follow);
      return false;
    }
    if (p.next) {
      setOffer(null);
      setFocus({ id: p.next.id, nonce: Date.now() });
      live.current.show(p.next.id, live.current.stage);
      return true;
    }
    const other = nextJobWithNew(live.current.allJobs ?? [], jobId);
    setOffer({
      forId: app.id,
      target: other
        ? { kind: "job", title: other.title, onGo: () => navigate(`/admin/jobs/${other.job_id}`) }
        : { kind: "done" },
    });
    setFocus({ id: app.id, nonce: Date.now() });
    return false;
  }

  return { arriving, offer, focus, reset, move, settled, offerUndo };
}
