import { cloneElement, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useTranslation } from "react-i18next";
import { Link, useParams } from "react-router-dom";

import LoadError from "@/components/admin/patterns/LoadError";
import PageTitle from "@/components/admin/patterns/PageTitle";
import DeskSkeleton from "@/components/admin/workspace/DeskSkeleton";
import { JOB_ASIDE_SURFACE_CLS, JOB_DESK_CLS, JOB_DESK_INNER_CLS, JOB_GRID_CLS } from "@/components/admin/workspace/jobLayout";
import { JOB_STAGES, stageOf, type JobStageKey } from "@/components/admin/workspace/workspaceStages";
import { UP_STATE } from "@/components/layout/routeDirection";
import Button from "@/components/ui/Button";
import EmptyState from "@/components/ui/EmptyState";
import InfiniteScrollFooter from "@/components/ui/InfiniteScrollFooter";
import { buttonClass } from "@/components/ui/interaction";
import { FADE, PAGE_IN_S, PAGE_OUT_S, PAGE_START_OPACITY, SETTLE, SLIDE_PX, SWAP } from "@/design/motion";
import { useIsWide } from "@/hooks/useIsWide";
import { useJobCounts } from "@/hooks/useJobCounts";
import { usePageTitle } from "@/hooks/usePageTitle";
import { useToastOffset } from "@/hooks/useToastOffset";
import { JobStatus, type ApplicationStatus } from "@/types/enums";

import { AnnounceContext } from "./announce";
import CandidatePage from "./components/CandidatePage";
import ClosedJob from "./components/ClosedJob";
import JobDialogs from "./components/JobDialogs";
import JobHeader from "./components/JobHeader";
import JobPreview from "./components/JobPreview";
import PendingApproval from "./components/PendingApproval";
import StageColumn, { type StageColumnHandle } from "./components/StageColumn";
import Verdict from "./components/Verdict";
import { applicationsOfStage, stageCounts } from "./jobPageUtils";
import { stageCountsOfRow } from "./jobStages";
import { useJob } from "./useJob";
import { useJobApplications } from "./useJobApplications";
import { useJobRoute } from "./useJobRoute";
import { useStageFlow, type MoveOptions } from "./useStageFlow";

/** Keeps the page's toasts above the phone's action bar. */
const TOAST_ABOVE_BAR = "6.25rem";

/**
 * `/admin/jobs/:jobId`: where the admin works one job. The stage column
 * (stages with counts, the open one unfolded to names) beside the candidate's
 * page. This component is layout and wiring only; data lives in the hooks.
 * The workspace is keyed by job, so switching job starts from a clean state.
 */
export default function AdminJobPage() {
  const { jobId } = useParams();
  return <JobWorkspace key={jobId} jobId={Number(jobId)} />;
}

function JobWorkspace({ jobId }: { jobId: number }) {
  const { t } = useTranslation("admin");
  const reduced = useReducedMotion();
  const isWide = useIsWide();
  const [editOpen, setEditOpen] = useState(false);
  const [contactOpen, setContactOpen] = useState(false);
  const [barId, setBarId] = useState<number | null>(null);
  const columnRef = useRef<StageColumnHandle>(null);
  const deskRef = useRef<HTMLDivElement>(null);
  const [announcement, setAnnouncement] = useState("");
  const [restore, setRestore] = useState<{ id: number; nonce: number } | null>(null);

  const { data: allJobs, reload: reloadCounts } = useJobCounts();
  const countsRow = allJobs?.find((j) => j.job_id === jobId);
  const { job, error: jobError, setJob, reload: reloadJob, republish } = useJob(jobId);
  // A job that is not found is titled by its not-found headline: the change re-runs the focus onto that h1.
  const pageTitle =
    jobError === "notFound"
      ? t("admin:jobPage.notFound.headline")
      : (job?.title ?? countsRow?.title ?? t("admin:jobPage.title"));
  usePageTitle(pageTitle);
  // The load-error page has a heading but no title change to focus it (the title is the job's, or "משרה", while
  // loading too), so it takes focus itself.
  const failedHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (jobError === "failed") failedHeading.current?.focus({ preventScroll: true });
  }, [jobError]);
  // The job's status, from the counts row until the job itself arrives (the stage and the desk are decided early).
  const jobStatus = job?.status ?? countsRow?.job_status ?? null;
  // A job waiting for approval: the desk shows the job itself, since approving publishes it.
  const pending = jobStatus === JobStatus.PENDING_APPROVAL;
  // A closed job: the desk shows what the job was until a candidate is picked (nobody is opened for the admin).
  const closed = jobStatus === JobStatus.CLOSED;
  const holdsDesk = pending || closed;

  const route = useJobRoute();
  const list = useJobApplications(jobId, route.candidate);
  const { items, updateItem } = list;

  // Counts: from the loaded list when it holds the whole job, else from the counts endpoint.
  const counts = useMemo(() => {
    const fromRow = stageCountsOfRow(countsRow);
    if (list.isLoading || list.hasMore) return fromRow;
    return stageCounts(items) as Record<JobStageKey, number | null>;
  }, [countsRow, list.isLoading, list.hasMore, items]);

  // The stage on screen: the URL's, else where the linked candidate is, else the first stage with work
  // (for a closed job whose candidates all closed with it, the closed stage, so its people are listed).
  const linked = route.candidate != null ? items.find((a) => a.id === route.candidate) : undefined;
  const firstWithWork =
    JOB_STAGES.find((s) => s.key !== "closed" && (counts[s.key] ?? 0) > 0)?.key ??
    (closed && (counts.closed ?? 0) > 0 ? "closed" : "new");
  const stage = route.stage ?? (linked ? stageOf(linked.status) : firstWithWork);
  const stageItems = applicationsOfStage(items, stage);
  const openApp = linked;

  // Wide: someone is always open when the stage has anyone (and stays open after
  // they move on, so the confirmation is seen). Phone: the stages first.
  const firstId = stageItems[0]?.id;
  const { select: selectInUrl } = route;
  // Not before the job's status is known: a closed or pending job keeps its desk for the job.
  const statusKnown = jobStatus != null;
  useEffect(() => {
    if (isWide && statusKnown && !holdsDesk && !list.isLoading && route.candidate == null && firstId != null) selectInUrl(firstId, stage);
  }, [isWide, statusKnown, holdsDesk, list.isLoading, route.candidate, firstId, stage, selectInUrl]);

  const flow = useStageFlow({
    jobId,
    items,
    updateItem,
    stage,
    openId: openApp?.id ?? null,
    isWide,
    allJobs: allJobs ?? null,
    reloadCounts,
    show: (id, to) => selectInUrl(id, to),
    measureRow: (id) => columnRef.current?.measure(id) ?? null,
  });

  // Phone: the toasts sit above the fixed action bar.
  useToastOffset(TOAST_ABOVE_BAR, !isWide && openApp != null);

  function selectCandidate(id: number) {
    flow.reset();
    selectInUrl(id, stage, { push: !isWide });
  }
  function pickStage(next: JobStageKey) {
    if (next === stage && (isWide || route.candidate == null)) return;
    flow.reset();
    setBarId(null);
    // Wide: open the stage's first candidate in the same navigation, so the list and the card change in one render
    // (the effect above would otherwise pick it a render later, with a skeleton frame between). A closed or
    // pending job keeps the job on the desk: a stage only lists its people until one is picked.
    const first = isWide && !holdsDesk && !list.isLoading ? (applicationsOfStage(items, next)[0]?.id ?? null) : null;
    selectInUrl(first, next);
  }
  function backToStages() {
    if (openApp) setRestore({ id: openApp.id, nonce: Date.now() });
    flow.reset();
    setBarId(null);
    route.back(stage);
  }
  function resetScroll() {
    if (deskRef.current) deskRef.current.scrollTop = 0;
  }
  const move = (app: NonNullable<typeof openApp>) => (to: ApplicationStatus, options?: MoveOptions) =>
    flow.move(app, to, options);
  // The phone bar keeps the leaving candidate's confirmation until the next card is fully in: name it
  // here, because no card animation has run yet when the first candidate was opened from the list.
  const settle = (app: NonNullable<typeof openApp>) => {
    const movedOn = flow.settled(app);
    if (movedOn) setBarId(app.id);
    return movedOn;
  };

  if (jobError === "notFound") {
    return (
      <div className="py-14">
        <PageTitle title={t("admin:jobPage.notFound.headline")} subtitle={t("admin:jobPage.notFound.description")}>
          <div className="mt-5">
            <Link to="/admin" state={UP_STATE} className={`${buttonClass({ variant: "link", size: "control-sm" })} -mx-3`}>
              {t("admin:jobPage.back")}
            </Link>
          </div>
        </PageTitle>
      </div>
    );
  }
  if (jobError) {
    return (
      <div className="pt-2 sm:pt-6">
        <PageTitle headingRef={failedHeading} tabIndex={-1} dir="auto" title={pageTitle} />
        <LoadError message={t("admin:jobPage.load.jobError")} onRetry={reloadJob} />
      </div>
    );
  }

  // Skeleton until the candidate can mount: loading, or the first one is about to be chosen for the admin.
  const awaitingFirst = isWide && (!statusKnown || !holdsDesk) && route.candidate == null && firstId != null;
  // Wide, with nobody to open in the stage on screen (an empty job, or one just republished): the desk shows the
  // job's details rather than nothing.
  const nobodyToOpen = isWide && job != null && !list.isLoading && firstId == null;
  const showPreview = (holdsDesk || nobodyToOpen) && route.candidate == null;
  // A linked candidate that is not on the loaded pages is being fetched, or turned out not to exist.
  const linkedGone = route.candidate != null && openApp == null && list.linkedGone;
  const linkedFailed = route.candidate != null && openApp == null && list.linkedFailed;
  const linkedPending = route.candidate != null && openApp == null && !list.linkedGone && !list.linkedFailed;
  // The job's details wait for the job itself (the status can be known earlier, from the counts row).
  const previewReady = showPreview && job != null;
  const showSkeleton =
    openApp == null && !linkedGone && !previewReady && (list.isLoading || awaitingFirst || linkedPending || showPreview);
  const showCard = isWide || openApp != null || route.candidate != null;
  const showStages = isWide || route.candidate == null;
  const offer = flow.offer && openApp && flow.offer.forId === openApp.id ? flow.offer.target : null;
  const barApp = items.find((a) => a.id === (barId ?? openApp?.id));
  // Reopening puts a candidate back in the pipeline: only while the job takes candidates.
  const canReopen = job?.status === JobStatus.PUBLISHED;
  const pageMotion = reduced
    ? { initial: { opacity: PAGE_START_OPACITY }, animate: { opacity: 1, transition: FADE } }
    : {
        initial: { opacity: 0, x: -SLIDE_PX },
        animate: { opacity: 1, x: 0, transition: { opacity: { duration: PAGE_IN_S }, x: SWAP } },
      };

  return (
    <AnnounceContext.Provider value={setAnnouncement}>
    <div className="flex min-h-0 flex-1 flex-col">
    {/* The page's h1 is the job, at every width: the title on screen is the switcher's button, and
        below wide an open candidate hides it. The candidate's name is the h2 under it. */}
    <h1 data-page-heading className="sr-only">
      {pageTitle}
    </h1>
    {/* A job waiting for approval says so above everything, until it is decided. */}
    <AnimatePresence initial={false}>
      {job?.status === JobStatus.PENDING_APPROVAL && (
        <motion.div
          key="approval"
          exit={reduced ? { opacity: 0, transition: FADE } : { opacity: 0, height: 0, transition: SETTLE }}
          className="shrink-0 overflow-hidden"
        >
          <div className="pb-4">
            <PendingApproval
              job={job}
              onDecided={(next) => {
                setJob(next);
                reloadCounts();
                // A reject closes it: reload for when it closed (and whether it may be republished).
                if (next.status === JobStatus.CLOSED) reloadJob();
              }}
            />
          </div>
        </motion.div>
      )}
      {/* Phone: only over the stages; an open candidate's page has the room, and says the job closed. */}
      {job?.status === JobStatus.CLOSED && (isWide || route.candidate == null) && (
        <motion.div
          key="closed"
          exit={reduced ? { opacity: 0, transition: FADE } : { opacity: 0, height: 0, transition: SETTLE }}
          className="shrink-0 overflow-hidden"
        >
          <div className="pb-4">
            <ClosedJob
              job={job}
              onRepublish={republish}
              onRepublished={(next) => {
                setJob(next);
                reloadCounts();
                // The answer to a plain `JobRead`: reload what only the detail carries (`can_republish`).
                reloadJob();
                // The bar and its button leave: keep the keyboard on the page, at the open stage.
                requestAnimationFrame(() =>
                  document.querySelector<HTMLElement>('[data-stage-head][aria-expanded="true"]')?.focus({ preventScroll: true }),
                );
              }}
              onShowJob={isWide && openApp ? () => selectInUrl(null, stage) : undefined}
            />
          </div>
        </motion.div>
      )}
    </AnimatePresence>
    <div className={JOB_GRID_CLS}>
      {/* One live region for the whole page: it outlives the candidate pages that fade in and out. */}
      <p role="status" aria-live="polite" className="sr-only">
        {announcement}
      </p>
      {showStages && (
        // Below wide: bleed 12px each side and pad it back, so the header's negative margins (hover wash, focus
      // outline) sit inside the scrollport instead of being clipped by its overflow.
      <aside
        aria-label={t("admin:jobPage.jobColumnLabel")}
        className={`min-h-0 overflow-y-auto pb-10 max-wide:-mx-3 max-wide:px-3 ${JOB_ASIDE_SURFACE_CLS}`}
      >
          <JobHeader
            jobId={jobId}
            title={job?.title ?? countsRow?.title ?? null}
            company={countsRow?.company_name ?? null}
            companyId={job?.company_id ?? null}
            location={job?.location ?? null}
            jobs={allJobs ?? []}
            onEdit={() => setEditOpen(true)}
            onContact={() => setContactOpen(true)}
            canEmail={job?.company_has_account !== false}
          />
          {/* Phone: the job to approve sits under the bar, before the stages. A closed one isn't repeated there: its bar says it. */}
          {!isWide && showPreview && pending && job && <JobPreview job={job} className="pb-8" />}
          <StageColumn
            ref={columnRef}
            counts={counts}
            openStage={stage}
            people={stageItems}
            isLoading={list.isLoading}
            error={list.error != null}
            selectedId={isWide ? (openApp?.id ?? null) : null}
            arriving={flow.arriving}
            restoreFocus={restore}
            onPickStage={pickStage}
            onSelect={selectCandidate}
            onRetry={list.reload}
            sentinel={<InfiniteScrollFooter sentinelRef={list.sentinelRef} isFetchingMore={list.isFetchingMore} />}
          />
        </aside>
      )}

      {showCard && (
        <DeskPane ref={deskRef}>
          {linkedFailed ? (
            <>
              <LoadError
                className="pb-2"
                message={t(list.linkedOffline ? "admin:jobPage.load.candidateOffline" : "admin:jobPage.load.candidateError")}
                onRetry={list.retryLinked}
              />
              {/* Below wide the stages are hidden while a candidate is in the URL, so this is the way back. */}
              {!isWide && (
                <Button type="button" variant="link" size="control-sm" onClick={backToStages}>
                  {t("admin:jobPage.backToStages")}
                </Button>
              )}
            </>
          ) : linkedGone ? (
            <EmptyState
              variant="plain"
              className="mx-auto max-w-[768px]"
              headline={t("admin:jobPage.candidateNotFound")}
              // Below wide the stages are hidden while a candidate is in the URL, so this is the way back.
              action={
                isWide ? undefined : (
                  <Button type="button" variant="link" size="control-sm" onClick={backToStages}>
                    {t("admin:jobPage.backToStages")}
                  </Button>
                )
              }
            />
          ) : showSkeleton ? (
            // Outside the presence: the first candidate then mounts already in, with no blank between.
            <DeskSkeleton />
          ) : (
            <CandidateSwap reduced={reduced} onSwapped={resetScroll}>
              {showPreview && job ? (
                <motion.div key="preview" {...pageMotion} exit={{ opacity: 0, transition: { duration: PAGE_OUT_S } }}>
                  <JobPreview job={job} label={pending ? undefined : t("admin:jobPage.preview.detailsLabel")} className="mx-auto" />
                </motion.div>
              ) : openApp && (
                <motion.div
                  key={openApp.id}
                  {...pageMotion}
                  exit={{ opacity: 0, transition: { duration: PAGE_OUT_S } }}
                  onAnimationComplete={() => setBarId(openApp.id)}
                >
                  <CandidatePage
                    app={openApp}
                    isWide={isWide}
                    offer={offer}
                    focusNonce={flow.focus?.id === openApp.id ? flow.focus.nonce : 0}
                    onBack={backToStages}
                    canReopen={canReopen}
                    onReplaced={(next) => updateItem((a) => a.id === next.id, (prev) => ({ ...prev, ...next }))}
                    onMove={move(openApp)}
                    onSettled={() => settle(openApp)}
                  />
                </motion.div>
              )}
            </CandidateSwap>
          )}
        </DeskPane>
      )}

      {/* Phone: the decision bar belongs to the candidate whose card is fully in; until then the old one stays, confirmed and inert. */}
      {!isWide && openApp && barApp && (
        <Verdict
          key={barApp.id}
          app={barApp}
          bar
          inert={barApp.id !== openApp.id}
          canReopen={canReopen}
          onMove={move(barApp)}
          onSettled={() => settle(barApp)}
        />
      )}

      <JobDialogs
        job={job}
        companyName={countsRow?.company_name}
        editOpen={editOpen}
        onEditClose={() => setEditOpen(false)}
        contactOpen={contactOpen}
        onContactClose={() => setContactOpen(false)}
        onSaved={(next) => {
          // A status change from the form (closing, reopening) reloads the job, for when it closed.
          if (next.status !== job?.status) reloadJob();
          setJob(next);
          reloadCounts();
        }}
      />
    </div>
    </div>
    </AnnounceContext.Provider>
  );
}

/**
 * One candidate's page replacing another's. Full motion: the old page fades out
 * before the next fades in, and the scroll goes back to the top in between
 * (focus uses preventScroll, so nothing else would do it). Reduced motion: no
 * exit and no wait, so the old page leaves in the same commit the next one
 * arrives (a zero-length exit still held it for a frame), and the scroll resets
 * before that commit is painted.
 */
function CandidateSwap({ reduced, onSwapped, children }: { reduced: boolean | null; onSwapped: () => void; children: React.ReactElement | null | undefined | false }) {
  const shownKey = useRef<React.Key | null>(null);
  const key = children ? children.key : null;
  // The first page to appear mounts already in (as AnimatePresence's initial={false} does); later ones fade in.
  const [firstKey] = useState(key);
  useLayoutEffect(() => {
    if (!reduced) return;
    if (shownKey.current != null && key != null && key !== shownKey.current) onSwapped();
    shownKey.current = key;
  }, [reduced, key, onSwapped]);
  if (reduced) return children && key === firstKey ? cloneElement(children as React.ReactElement<{ initial?: boolean }>, { initial: false }) : <>{children}</>;
  return (
    <AnimatePresence mode="wait" initial={false} onExitComplete={onSwapped}>
      {children}
    </AnimatePresence>
  );
}

/** The scrolling area of the candidate's page. */
function DeskPane({ children, ref }: { children: React.ReactNode; ref: React.Ref<HTMLDivElement> }) {
  return (
    <div ref={ref} className={`${JOB_DESK_CLS} overflow-y-auto`}>
      <div className={JOB_DESK_INNER_CLS}>{children}</div>
    </div>
  );
}
