import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useTranslation } from "react-i18next";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";

import { stageCount, WORKSPACE_STAGES } from "@/components/admin/workspace/workspaceStages";
import ConfirmDialog from "@/components/ui/ConfirmDialog";
import ErrorState from "@/components/ui/ErrorState";
import InfiniteScrollFooter from "@/components/ui/InfiniteScrollFooter";
import { useInfiniteList } from "@/hooks/useInfiniteList";
import { useIsWide } from "@/hooks/useIsWide";
import { usePageTitle } from "@/hooks/usePageTitle";
import { useToast } from "@/hooks/useToast";
import JobDialog from "@/pages/admin/components/JobDialog";
import { getApplication, getApplications, updateApplicationStatus } from "@/services/adminApplications";
import { deleteJob, getJob } from "@/services/adminJobs";
import type { ApplicationWithDetails } from "@/types/candidates";
import { ApplicationStatus } from "@/types/enums";
import type { JobRead } from "@/types/jobs";
import { formatTimeAgo } from "@/utils/formatDate";

import { useJobCounts } from "../home/useJobCounts";
import CandidatePage from "./components/CandidatePage";
import DeskSkeleton from "./components/DeskSkeleton";
import StageColumn, { type Arriving } from "./components/StageColumn";
import UndoToast from "./components/UndoToast";
import Verdict from "./components/Verdict";
import { PAGE_IN_S, PAGE_OUT_S, PAGE_SLIDE_PX, REST_MS, calm } from "./jobMotion";
import { applicationsOfStage, newCountOf, nextAfter, stageCounts } from "./jobPageUtils";
import { JOB_STAGES, stageFromParam, stageOf, type JobStageKey } from "./jobStages";

import type { NextOfferTarget } from "./components/NextOffer";

const PAGE_SIZE = 100;
/** The name's flight into its stage, before it rests. */
const TRAVEL_MS = 300;

interface Pending {
  fromId: number;
  next: ApplicationWithDetails | null;
}

interface Undo {
  id: number;
  name: string;
  previous: ApplicationStatus;
}

/**
 * `/admin/jobs/:jobId`: where the admin works one job. The stage column
 * (stages with counts, the open one unfolded to names) beside the candidate's
 * page. The shell renders at once from cached counts, so the route's slide
 * plays on real structure and data fills in without a shift.
 * `?stage=<STATUS|key>&candidate=<id>` preselects a stage and a candidate.
 */
export default function AdminJobPage() {
  const { t } = useTranslation("admin");
  const params = useParams();
  const jobId = Number(params.jobId);
  const [search] = useSearchParams();
  const navigate = useNavigate();
  const toast = useToast();
  const reduced = useReducedMotion();
  const isWide = useIsWide();

  const { data: allJobs, reload: reloadCounts } = useJobCounts();
  const countsRow = allJobs?.find((j) => j.job_id === jobId);

  const [job, setJob] = useState<JobRead | null>(null);
  const [jobError, setJobError] = useState(false);
  useEffect(() => {
    const ctrl = new AbortController();
    getJob(jobId, ctrl.signal)
      .then((j) => {
        setJob(j);
        setJobError(false);
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setJobError(true);
      });
    return () => ctrl.abort();
  }, [jobId]);
  usePageTitle(job?.title ?? countsRow?.title ?? t("admin:jobPage.title"));

  const fetcher = useCallback(
    (cursor: string | null) =>
      getApplications({ job_id: jobId, sort: "created_at", order: "asc", limit: PAGE_SIZE, cursor }),
    [jobId],
  );
  const list = useInfiniteList<ApplicationWithDetails>(fetcher);
  const { items, updateItem, prependItem } = list;

  const paramStage = stageFromParam(search.get("stage"));
  const paramCandidate = Number(search.get("candidate")) || null;

  const [chosenStage, setChosenStage] = useState<JobStageKey | null>(null);
  const [selectedId, setSelectedId] = useState<number | null>(paramCandidate);
  const [offer, setOffer] = useState<{ forId: number; target: NextOfferTarget } | null>(null);
  const [arriving, setArriving] = useState<Arriving | null>(null);
  const [undo, setUndo] = useState<Undo | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const pending = useRef<Pending | null>(null);
  const arrivalTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const desk = useRef<HTMLDivElement>(null);
  useEffect(
    () => () => {
      if (arrivalTimer.current) clearTimeout(arrivalTimer.current);
    },
    [],
  );

  const listCounts = useMemo(() => stageCounts(items), [items]);
  const counts = useMemo(() => {
    const out = {} as Record<JobStageKey, number | null>;
    for (const s of JOB_STAGES) {
      const fromRow = countsRow && s.key !== "closed" ? stageCount(countsRow.counts, WORKSPACE_STAGES[JOB_STAGES.indexOf(s)]) : null;
      out[s.key] = list.isLoading ? fromRow : listCounts[s.key];
    }
    return out;
  }, [countsRow, list.isLoading, listCounts]);

  // The stage on screen: the admin's choice, else the deep link's, else where
  // the linked candidate is, else the first stage that has work.
  const linked = paramCandidate != null ? items.find((a) => a.id === paramCandidate) : undefined;
  const firstWithWork = JOB_STAGES.find((s) => s.key !== "closed" && (counts[s.key] ?? 0) > 0)?.key ?? "new";
  const stage = chosenStage ?? paramStage ?? (linked ? stageOf(linked.status) : firstWithWork);

  const stageItems = useMemo(() => applicationsOfStage(items, stage), [items, stage]);
  // Wide: someone is always open when the stage has anyone, and the page stays
  // on them after they move on (so the confirmation is seen). Phone: stages
  // first, the candidate once someone is picked.
  if (isWide && selectedId == null && !list.isLoading && stageItems[0]) {
    setSelectedId(stageItems[0].id);
  }
  const openApp = items.find((a) => a.id === selectedId);

  // A deep-linked candidate beyond the first page: fetch just that one.
  const [fetchedLink, setFetchedLink] = useState<number | null>(null);
  if (paramCandidate != null && !list.isLoading && !linked && fetchedLink !== paramCandidate) {
    setFetchedLink(paramCandidate);
    getApplication(paramCandidate)
      .then((a) => {
        if (a.job_id === jobId) prependItem(a);
      })
      .catch(() => undefined);
  }

  function select(id: number) {
    setOffer(null);
    setSelectedId(id);
  }

  function pickStage(next: JobStageKey) {
    if (next === stage && (isWide || selectedId == null)) return;
    setOffer(null);
    setChosenStage(next);
    setSelectedId(null);
  }

  async function move(app: ApplicationWithDetails, to: ApplicationStatus) {
    const before = applicationsOfStage(items, stageOf(app.status));
    const previous = app.status;
    const res = await updateApplicationStatus(app.id, { status: to });
    pending.current = { fromId: app.id, next: nextAfter(before, app.id) };
    const toStage = stageOf(res.status);
    // The name flies into its stage, rests there, then folds into the count.
    if (isWide && toStage !== stage) {
      setArriving({
        id: app.id,
        name: app.candidate.full_name,
        ago: formatTimeAgo(app.created_at),
        stage: toStage,
      });
      if (arrivalTimer.current) clearTimeout(arrivalTimer.current);
      arrivalTimer.current = setTimeout(() => setArriving(null), reduced ? 0 : TRAVEL_MS + REST_MS);
    }
    updateItem(
      (a) => a.id === app.id,
      (prev) => ({ ...prev, status: res.status, updated_at: res.updated_at }),
    );
    reloadCounts();
    if (previous === ApplicationStatus.PENDING_ADMIN_REVIEW && to === ApplicationStatus.PENDING_CONTACT) {
      setUndo({ id: app.id, name: app.candidate.full_name, previous });
    }
  }

  // After the confirmation: on to the next candidate in the stage; with nobody
  // left, offer the next job that has new candidates.
  function settled(app: ApplicationWithDetails) {
    const p = pending.current;
    pending.current = null;
    if (!p || p.fromId !== app.id) return;
    if (p.next) {
      select(p.next.id);
      return;
    }
    const other = allJobs?.find((j) => j.job_id !== jobId && newCountOf(j) > 0);
    setOffer({
      forId: app.id,
      target: other
        ? { kind: "job", title: other.title, onGo: () => navigate(`/admin/jobs/${other.job_id}`) }
        : { kind: "done" },
    });
  }

  async function undoMove() {
    if (!undo) return;
    const u = undo;
    setUndo(null);
    pending.current = null;
    try {
      const res = await updateApplicationStatus(u.id, { status: u.previous });
      updateItem(
        (a) => a.id === u.id,
        (prev) => ({ ...prev, status: res.status, updated_at: res.updated_at }),
      );
      setArriving(null);
      setChosenStage(stageOf(u.previous));
      select(u.id);
      reloadCounts();
    } catch {
      toast.error(t("admin:jobPage.undo.failed"));
    }
  }

  async function handleDelete() {
    try {
      await deleteJob(jobId);
      toast.success(t("admin:jobPage.deleteDone"));
      navigate("/admin");
    } catch {
      toast.error(t("admin:jobPage.deleteFailed"));
    } finally {
      setDeleteOpen(false);
    }
  }

  if (jobError) {
    return <ErrorState variant="plain" message={t("admin:jobPage.load.jobError")} />;
  }

  const showCard = isWide || selectedId != null;
  const showStages = isWide || selectedId == null;
  const offerFor = offer && openApp && offer.forId === openApp.id ? offer.target : null;
  const pageMotion = reduced
    ? { initial: { opacity: 0 }, animate: { opacity: 1 }, transition: { duration: 0.12 } }
    : {
        initial: { opacity: 0, x: -PAGE_SLIDE_PX },
        animate: { opacity: 1, x: 0, transition: { opacity: { duration: PAGE_IN_S }, x: calm(0.28) } },
      };

  return (
    <div className="flex min-h-0 flex-1 flex-col min-[900px]:grid min-[900px]:grid-cols-[320px_minmax(0,1fr)] min-[900px]:gap-8">
      {showStages && (
        <div className="min-h-0 overflow-y-auto pb-10 min-[900px]:pe-2">
          <StageColumn
            title={job?.title ?? countsRow?.title ?? null}
            company={countsRow?.company_name ?? null}
            location={job?.location ?? null}
            jobId={jobId}
            jobs={allJobs ?? []}
            counts={counts}
            openStage={stage}
            people={stageItems}
            isLoading={list.isLoading}
            error={list.error != null}
            selectedId={isWide ? (openApp?.id ?? null) : null}
            arriving={arriving}
            onPickStage={pickStage}
            onSelect={select}
            onRetry={list.reload}
            onEdit={() => setEditOpen(true)}
            sentinel={<InfiniteScrollFooter sentinelRef={list.sentinelRef} isFetchingMore={list.isFetchingMore} />}
          />
        </div>
      )}

      {showCard && (
        <div ref={desk} className="min-h-0 flex-1 overflow-y-auto min-[900px]:px-2">
          <AnimatePresence
            mode="wait"
            initial={false}
            onExitComplete={() => {
              if (desk.current) desk.current.scrollTop = 0;
            }}
          >
            {openApp ? (
              <motion.div
                key={openApp.id}
                {...pageMotion}
                exit={{ opacity: 0, transition: { duration: PAGE_OUT_S } }}
              >
                <CandidatePage
                  app={openApp}
                  isWide={isWide}
                  offer={offerFor}
                  onBack={() => {
                    setOffer(null);
                    setSelectedId(null);
                  }}
                  onMove={(to) => move(openApp, to)}
                  onSettled={() => settled(openApp)}
                />
              </motion.div>
            ) : list.isLoading ? (
              <motion.div key="skeleton" exit={{ opacity: 0, transition: { duration: PAGE_OUT_S } }}>
                <DeskSkeleton />
              </motion.div>
            ) : null}
          </AnimatePresence>
        </div>
      )}

      {!isWide && openApp && (
        <Verdict key={openApp.id} app={openApp} bar onMove={(to) => move(openApp, to)} onSettled={() => settled(openApp)} />
      )}

      <AnimatePresence>
        {undo && <UndoToast key={undo.id} name={undo.name} onUndo={() => void undoMove()} onExpire={() => setUndo(null)} />}
      </AnimatePresence>

      <JobDialog
        job={editOpen ? job : null}
        companyName={countsRow?.company_name}
        onClose={() => setEditOpen(false)}
        onSaved={(next) => {
          setJob(next);
          reloadCounts();
          toast.success(t("admin:jobPage.saved"));
        }}
        onError={() => toast.error(t("admin:jobPage.saveFailed"))}
        onDelete={() => {
          setEditOpen(false);
          setDeleteOpen(true);
        }}
      />
      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title={t("admin:jobs.deleteConfirmTitle")}
        message={t("admin:jobs.deleteConfirmMessage")}
        confirmLabel={t("admin:jobs.deleteConfirmYes")}
        variant="danger"
        onConfirm={handleDelete}
      />
    </div>
  );
}
