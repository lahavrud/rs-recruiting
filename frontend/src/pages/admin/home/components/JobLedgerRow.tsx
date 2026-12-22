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
              className="inline-flex min-h-9 items-baseline gap-2 py-1.5 text-[15px] text-white/90 underline-offset-4 transition-colors hover:text-white hover:underline focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-white/35"
            >
              {c.full_name}
              <small
                className={`text-[13px] ${
                  days >= LATE_AFTER_DAYS ? "font-medium text-white" : "text-white/65"
                }`}
              >
                {wait}
              </small>
            </Link>
          </li>
        );
      })}
      {more > 0 && (
        <li className="inline-flex min-h-9 items-center text-[13px] text-white/65">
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
}: {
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
    transition: reduce ? { duration: 0.12 } : GLIDE,
  };

  if (tall) {
    return (
      <motion.li
        {...glide}
        className={`group relative mb-3 grid gap-y-5 bg-card px-[18px] py-6 transition-colors hover:bg-card-raised min-[900px]:items-center min-[900px]:px-7 min-[900px]:py-6.5 ${LEDGER_COLS}`}
      >
        <div className="min-w-0">
          <Link to={to} className={`block ${titleLink}`}>
            <span className="block text-[clamp(1.2rem,2vw,1.5rem)] leading-tight font-bold text-white/95">
              {job.title}
            </span>
          </Link>
          <p className="mt-1.5">
            <CompanyName name={job.company_name} className="text-[15px] text-white/65!" />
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
      className={`relative grid items-center gap-y-2 py-3.5 transition-colors hover:bg-white/3 min-[900px]:pe-[29px] ${LEDGER_COLS}`}
    >
      <Link
        to={to}
        className={`flex min-w-0 flex-wrap items-baseline gap-x-3.5 gap-y-0.5 ${titleLink}`}
      >
        <span className="text-base font-medium text-white/80">{job.title}</span>
        <CompanyName name={job.company_name} className="text-[14px] text-white/60!" />
      </Link>
      <div className="hidden min-[900px]:block">
        <StagePipeline jobId={job.job_id} counts={job.counts} variant="slim" />
      </div>
    </motion.li>
  );
}
