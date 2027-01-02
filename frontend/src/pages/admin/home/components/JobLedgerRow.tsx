import { useState } from "react";

import { motion, useReducedMotion } from "motion/react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";

import { daysSince, isPendingApproval, splitWaiting } from "@/components/admin/workspace/jobCounts";
import StagePipeline from "@/components/admin/workspace/StagePipeline";
import { jobPath } from "@/components/admin/workspace/workspaceStages";
import CompanyName from "@/components/ui/CompanyName";
import { interactiveOverlay } from "@/components/ui/interaction";
import { interactive } from "@/design/interactive";
import { FADE, GLIDE_DELAY_S, LIFT_FADE_S, SPRING } from "@/design/motion";
import { preloadJobPage } from "@/pages/admin/job/preloadJobPage";
import { ApplicationStatus } from "@/types/enums";
import type { JobApplicationCounts, NewCandidate } from "@/types/jobs";
import { formatDateLong } from "@/utils/formatDate";

import { LATE_AFTER_DAYS, MAX_NAMES } from "../homeUtils";

/** Column layout shared by the section headers and the rows, so they align. */
export const LEDGER_COLS =
  "wide:grid-cols-[minmax(0,1fr)_440px] wide:gap-x-8";


/**
 * A company-posted job the admin has not approved yet: it waits in the non-open tab until approved on its page.
 * A status, so it wears the stage map's "new" hue (a dot and the label); on the phone it takes its own line.
 */
function PendingLabel() {
  const { t } = useTranslation("admin");
  return (
    <span className="inline-flex items-center gap-1.5 text-meta font-medium text-stage-new-text max-wide:basis-full">
      <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-stage-new" />
      {t("admin:jobs.statusLabels.PENDING_APPROVAL")}
    </span>
  );
}

/**
 * A published job that has stopped drawing applications: a quiet note that nudges toward
 * closing it. Muted, not a stage hue (it is a fact about the job, not a stage); on the
 * phone it takes its own line.
 */
function StaleLabel({ job }: { job: JobApplicationCounts }) {
  const { t } = useTranslation("admin");
  return (
    <span className="inline-flex items-center gap-1.5 text-small text-fg-muted max-wide:basis-full">
      <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-fg-muted" />
      {job.last_application_at
        ? t("admin:home.stale.since", { date: formatDateLong(job.last_application_at) })
        : t("admin:home.stale.never")}
    </span>
  );
}

const nameLink = `inline-flex min-h-9 items-baseline gap-2 py-1.5 text-body ${interactive.link} pointer-events-auto focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-white/35`;

/**
 * One line of pending candidates. "recent" ones (under LONG_WAIT_DAYS) are the
 * new work and say how long they have waited; "long" ones are quieter and give
 * the date they applied. Both open the candidate on the job page.
 */
function NameLine({
  job,
  candidates,
  kind,
  now,
  className,
}: {
  job: JobApplicationCounts;
  candidates: NewCandidate[];
  kind: "recent" | "long";
  now: Date;
  /** Top margin: the first line sits apart from the company name, the second close under the first. */
  className: string;
}) {
  const { t } = useTranslation("admin");
  const shown = candidates.slice(0, MAX_NAMES);
  const more = candidates.length - shown.length;
  if (shown.length === 0) return null;
  const recent = kind === "recent";
  const wait = (c: NewCandidate) => {
    if (!recent) return t("admin:home.wait.since", { date: formatDateLong(c.applied_at) });
    const days = daysSince(c.applied_at, now);
    if (days === 0) return t("admin:home.wait.today");
    if (days === 1) return t("admin:home.wait.yesterday");
    return t("admin:home.wait.days", { count: days });
  };
  return (
    <ul className={`pointer-events-none relative z-10 flex flex-wrap gap-x-6 ${className}`}>
      {/* Below wide the label is a line of its own: inline, the larger type left it alone on a
          line at random (a long name and date don't fit beside it at 400, nor kept with it at 360). */}
      <li
        className={`inline-flex min-h-9 items-center text-meta max-wide:min-h-7 max-wide:basis-full ${
          recent ? "font-medium text-stage-new-text" : "text-fg-muted"
        }`}
      >
        {t(recent ? "admin:home.newLabel" : "admin:home.longLabel")}
      </li>
      {shown.map((c) => {
        const late = recent && daysSince(c.applied_at, now) >= LATE_AFTER_DAYS;
        return (
          <li key={c.application_id}>
            <Link
              to={jobPath(job.job_id, {
                status: ApplicationStatus.PENDING_ADMIN_REVIEW,
                applicationId: c.application_id,
              })}
              className={`${nameLink} ${
                recent ? "text-fg" : "text-fg-muted"
              }`}
            >
              <span dir="auto">{c.full_name}</span>
              <small
                className={`text-meta ${late ? "font-medium text-stage-contact-text" : "text-fg-muted"}`}
              >
                {wait(c)}
              </small>
            </Link>
          </li>
        );
      })}
      {more > 0 && (
        <li className="inline-flex min-h-9 items-center text-meta text-fg-muted">
          {t("admin:home.more", { count: more })}
        </li>
      )}
    </ul>
  );
}

/** The job's pending candidates: the new ones, then (quieter) the ones waiting LONG_WAIT_DAYS or more. */
function WaitingNames({ job, now }: { job: JobApplicationCounts; now: Date }) {
  const { recent, long } = splitWaiting(job.new_candidates, now);
  return (
    <>
      <NameLine job={job} candidates={recent} kind="recent" now={now} className="mt-3" />
      <NameLine job={job} candidates={long} kind="long" now={now} className={recent.length > 0 ? "mt-1" : "mt-3"} />
    </>
  );
}

/**
 * One job in the ledger. "tall" rows (work waiting) are a raised card with the
 * waiting names; "slim" rows are a single quiet line. The whole row opens the
 * job; names and stage nodes open it at that candidate or stage.
 */
export default function JobLedgerRow({
  job,
  variant,
  index,
  now,
  pipeline = true,
}: {
  index: number;
  job: JobApplicationCounts;
  variant: "tall" | "slim";
  /** The page's clock, shared with the status line. */
  now: Date;
  /** False: a slim row with nobody in a stage (the closed tab) is one line across, with no stage strip. */
  pipeline?: boolean;
}) {
  const tall = variant === "tall";
  const to = jobPath(job.job_id);
  // The chunk is fetched as the pointer arrives, so the click finds it loaded.
  const warm = { onPointerEnter: preloadJobPage, onPointerDown: preloadJobPage };
  const reduce = useReducedMotion();
  // Rows glide when a refetch reorders the ledger and fade out when they leave.
  const glide = {
    layout: reduce ? false : ("position" as const),
    exit: { opacity: 0 },
    // Wait for the route transition to settle before rows move.
    transition: reduce ? FADE : { ...SPRING, delay: GLIDE_DELAY_S },
  };
  // A row that moves up must paint over the one it passes until it lands.
  const [prevIndex, setPrevIndex] = useState(index);
  const [isRising, setIsRising] = useState(false);
  if (prevIndex !== index) {
    setIsRising(index < prevIndex);
    setPrevIndex(index);
  }
  const riseProps = {
    // Lifted while it moves, so it reads as a separate card over its neighbour.
    // Tone and shadow fade in and out (~150ms) instead of switching in one frame.
    style: isRising ? { zIndex: 10 } : undefined,
    animate: {
      backgroundColor: isRising
        ? "var(--color-admin-lift)"
        : tall
          ? "var(--color-admin-row)"
          : "var(--color-admin-lift-clear)",
      boxShadow: isRising ? "var(--shadow-admin-lift)" : "var(--shadow-admin-lift-clear)",
    },
    transition: reduce
      ? FADE
      : {
          ...SPRING,
          delay: GLIDE_DELAY_S,
          backgroundColor: { duration: LIFT_FADE_S, delay: 0 },
          boxShadow: { duration: LIFT_FADE_S, delay: 0 },
        },
    onLayoutAnimationComplete: () => setIsRising(false),
  };

  if (tall) {
    return (
      <motion.li
        {...glide}
        {...riseProps}
        {...warm}
        className={`group relative mb-3 grid gap-y-5 bg-surface-row ${interactiveOverlay} px-[18px] py-6 wide:items-center wide:px-7 wide:py-6.5 ${LEDGER_COLS}`}
      >
        <div className="min-w-0">
          <Link to={to} className={`block ${interactive.cover}`}>
            <span className="block text-[clamp(1.2rem,2vw,1.5rem)] leading-tight font-bold text-fg">
              {/* A title is its own direction: "Senior Facilities Manager." keeps its period at its end. */}
              <span dir="auto">{job.title}</span>
            </span>
          </Link>
          <p className="mt-1.5 flex flex-wrap items-baseline gap-x-3.5 gap-y-1">
            <CompanyName name={job.company_name} surface="raised" className="text-body" />
            {job.stale && <StaleLabel job={job} />}
          </p>
          <WaitingNames job={job} now={now} />
        </div>
        <StagePipeline jobId={job.job_id} counts={job.counts} variant="tall" />
      </motion.li>
    );
  }

  return (
    <motion.li
      {...glide}
      {...riseProps}
      {...warm}
      className={`relative grid items-center gap-y-2 py-3.5 ${interactiveOverlay} ${pipeline ? `wide:pe-[29px] ${LEDGER_COLS}` : ""}`}
    >
      <Link
        to={to}
        className={`flex min-w-0 flex-wrap items-baseline gap-x-3.5 gap-y-0.5 ${interactive.cover}`}
      >
        <span className="text-base font-medium text-fg">
          <span dir="auto">{job.title}</span>
        </span>
        <CompanyName name={job.company_name} className="text-small" />
        {isPendingApproval(job) && <PendingLabel />}
        {job.stale && <StaleLabel job={job} />}
      </Link>
      {pipeline && (
        <div className="hidden wide:block">
          <StagePipeline jobId={job.job_id} counts={job.counts} variant="slim" />
        </div>
      )}
    </motion.li>
  );
}
