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
              className="inline-flex min-h-9 items-baseline gap-2 py-1.5 text-[13.5px] text-white/90 transition-colors hover:text-gold focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-white/35"
            >
              {c.full_name}
              <small
                className={`text-xs font-light ${
                  days >= LATE_AFTER_DAYS ? "text-gold" : "text-white/50"
                }`}
              >
                {wait}
              </small>
            </Link>
          </li>
        );
      })}
      {more > 0 && (
        <li className="inline-flex min-h-9 items-center text-[12.5px] text-white/50">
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

  if (tall) {
    return (
      <li
        className={`group relative mb-3.5 grid gap-y-5 border border-white/7 bg-card px-[18px] py-6 shadow-[0_20px_40px_-24px_rgba(0,0,0,0.7)] transition-colors hover:bg-card-raised min-[900px]:items-center min-[900px]:px-7 min-[900px]:py-6.5 ${LEDGER_COLS}`}
      >
        <span
          aria-hidden="true"
          className="brass-hairline absolute inset-x-0 -top-px h-px opacity-40 transition-opacity group-hover:opacity-100"
        />
        <div className="min-w-0">
          <Link to={to} className={`block ${titleLink}`}>
            <span className="block text-[clamp(1.2rem,2vw,1.5rem)] leading-tight font-bold text-white/95 transition-colors group-hover:text-gold">
              {job.title}
            </span>
          </Link>
          <p className="mt-1.5 text-[13px]">
            <CompanyName name={job.company_name} />
          </p>
          <WaitingNames job={job} />
        </div>
        <StagePipeline jobId={job.job_id} counts={job.counts} variant="tall" />
      </li>
    );
  }

  return (
    <li
      className={`relative grid items-center gap-y-2 border-b border-white/7 py-3 transition-colors hover:bg-white/2 min-[900px]:pe-[29px] ${LEDGER_COLS}`}
    >
      <Link
        to={to}
        className={`flex min-w-0 flex-wrap items-baseline gap-x-3.5 gap-y-0.5 ${titleLink}`}
      >
        <span className="text-[15px] font-medium text-white/70">{job.title}</span>
        <CompanyName name={job.company_name} className="text-[12.5px]" />
      </Link>
      <div className="hidden min-[900px]:block">
        <StagePipeline jobId={job.job_id} counts={job.counts} variant="slim" />
      </div>
    </li>
  );
}
