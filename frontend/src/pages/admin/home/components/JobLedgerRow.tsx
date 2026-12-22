import { useState } from "react";

import { motion, useReducedMotion } from "motion/react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";

import StagePipeline from "@/components/admin/workspace/StagePipeline";
import { jobPath } from "@/components/admin/workspace/workspaceStages";
import CompanyName from "@/components/ui/CompanyName";
import { ApplicationStatus } from "@/types/enums";
import type { JobApplicationCounts } from "@/types/jobs";

import { daysSince, LATE_AFTER_DAYS, MAX_NAMES } from "../homeUtils";

/** Column layout shared by the section headers and the rows, so they align. */
export const LEDGER_COLS =
  "min-[900px]:grid-cols-[minmax(0,1fr)_440px] min-[900px]:gap-x-8";

const GLIDE_DELAY = 0.2;
/** The lifted tone and shadow fade over this long, in and out. */
const LIFT_FADE_S = 0.15;
const GLIDE = { type: "spring", stiffness: 420, damping: 38 } as const;

const titleLink =
  "after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:outline focus-visible:after:outline-1 focus-visible:after:outline-offset-2 focus-visible:after:outline-white/35";

function WaitingNames({ job }: { job: JobApplicationCounts }) {
  const { t } = useTranslation("admin");
  const now = new Date();
  const shown = job.new_candidates.slice(0, MAX_NAMES);
  const more = job.new_candidates.length - shown.length;
  if (shown.length === 0) return null;
  return (
    <ul className="relative z-10 mt-3 flex flex-wrap gap-x-6">
      <li className="inline-flex min-h-9 items-center text-[13px] font-medium text-stage-new-text">
        {t("admin:home.newLabel")}
      </li>
      {shown.map((c) => {
        const days = daysSince(c.applied_at, now);
        const wait =
          days === 0
            ? t("admin:home.wait.today")
            : days === 1
              ? t("admin:home.wait.yesterday")
              : t("admin:home.wait.days", { count: days });
        return (
          <li key={c.application_id}>
            <Link
              to={jobPath(job.job_id, {
                status: ApplicationStatus.PENDING_ADMIN_REVIEW,
                applicationId: c.application_id,
              })}
              className="inline-flex min-h-9 items-baseline gap-2 py-1.5 text-[15px] text-admin-text underline-offset-4 transition-colors hover:underline focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-white/35"
            >
              {c.full_name}
              <small
                className={`text-[13px] ${
                  days >= LATE_AFTER_DAYS ? "font-medium text-stage-contact-text" : "text-admin-muted"
                }`}
              >
                {wait}
              </small>
            </Link>
          </li>
        );
      })}
      {more > 0 && (
        <li className="inline-flex min-h-9 items-center text-[13px] text-admin-muted">
          {t("admin:home.more", { count: more })}
        </li>
      )}
    </ul>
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
}: {
  index: number;
  job: JobApplicationCounts;
  variant: "tall" | "slim";
}) {
  const tall = variant === "tall";
  const to = jobPath(job.job_id);
  const reduce = useReducedMotion();
  // Rows glide when a refetch reorders the ledger and fade out when they leave.
  const glide = {
    layout: reduce ? false : ("position" as const),
    exit: { opacity: 0 },
    // Wait for the route transition to settle before rows move.
    transition: reduce ? { duration: 0.12 } : { ...GLIDE, delay: GLIDE_DELAY },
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
      backgroundColor: isRising ? "#272019" : tall ? "#1f1a15" : "rgba(39, 32, 25, 0)",
      boxShadow: isRising ? "0 10px 28px rgb(0 0 0 / 0.5)" : "0 10px 28px rgb(0 0 0 / 0)",
    },
    transition: reduce
      ? { duration: 0.12 }
      : {
          ...GLIDE,
          delay: GLIDE_DELAY,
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
        className={`group relative mb-3 grid gap-y-5 bg-admin-row px-[18px] py-6 min-[900px]:items-center min-[900px]:px-7 min-[900px]:py-6.5 ${LEDGER_COLS}`}
      >
        <div className="min-w-0">
          <Link to={to} className={`block ${titleLink}`}>
            <span className="block text-[clamp(1.2rem,2vw,1.5rem)] leading-tight font-bold text-admin-text">
              {job.title}
            </span>
          </Link>
          <p className="mt-1.5">
            <CompanyName name={job.company_name} className="text-[15px]" />
          </p>
          <WaitingNames job={job} />
        </div>
        <StagePipeline jobId={job.job_id} counts={job.counts} variant="tall" />
      </motion.li>
    );
  }

  return (
    <motion.li
      {...glide}
      {...riseProps}
      className={`relative grid items-center gap-y-2 py-3.5 transition-colors hover:bg-white/3 min-[900px]:pe-[29px] ${LEDGER_COLS}`}
    >
      <Link
        to={to}
        className={`flex min-w-0 flex-wrap items-baseline gap-x-3.5 gap-y-0.5 ${titleLink}`}
      >
        <span className="text-base font-medium text-admin-text">{job.title}</span>
        <CompanyName name={job.company_name} className="text-[14px]" />
      </Link>
      <div className="hidden min-[900px]:block">
        <StagePipeline jobId={job.job_id} counts={job.counts} variant="slim" />
      </div>
    </motion.li>
  );
}
