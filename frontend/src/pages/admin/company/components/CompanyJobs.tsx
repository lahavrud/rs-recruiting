import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";

import StagePipeline from "@/components/admin/workspace/StagePipeline";
import {
  jobPath,
  stageLabelKey,
  WORKSPACE_STAGES,
} from "@/components/admin/workspace/workspaceStages";
import { interactiveOverlay } from "@/components/ui/interaction";
import Skeleton from "@/components/ui/Skeleton";
import { preloadJobPage } from "@/pages/admin/job/preloadJobPage";
import type { CompanyPageJob } from "@/types/companies";
import { JobStatus } from "@/types/enums";
import type { JobApplicationCounts } from "@/types/jobs";
import { formatDateLong } from "@/utils/formatDate";

import { orderJobs } from "../companyPageUtils";

/** A job waiting for approval wears the "new" stage's hue, as on the home. */
const WAITING_HUE = WORKSPACE_STAGES[0].hue;

/** The home ledger's columns: the job, then its four stages, so the two pages read alike. */
const COLS = "wide:grid-cols-[minmax(0,1fr)_440px] wide:gap-x-8";

const titleLink =
  "after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:outline focus-visible:after:outline-1 focus-visible:after:outline-offset-2 focus-visible:after:outline-(--color-focus)";

/**
 * The company's jobs, open ones first: each with its status, when it went live, and its
 * candidates per stage (from the shared counts store, as on the home). A row opens the job;
 * a stage opens it at that stage.
 */
export default function CompanyJobs({
  jobs,
  counts,
}: {
  jobs: CompanyPageJob[];
  /** The shared per-job counts; null while they load. */
  counts: JobApplicationCounts[] | null;
}) {
  const { t } = useTranslation("admin");
  const byId = new Map(counts?.map((c) => [c.job_id, c.counts]));
  return (
    <section aria-labelledby="company-jobs" className="pb-12">
      <div
        className={`grid items-end border-b border-line pb-2 ${COLS} wide:pe-[29px]`}
      >
        <h2
          id="company-jobs"
          className="flex items-baseline gap-2.5 text-body font-bold text-fg"
        >
          {t("admin:companyPage.jobs.title")}
          <span className="text-small font-normal text-fg-muted tabular-nums">
            {jobs.length}
          </span>
        </h2>
        {jobs.length > 0 && (
          <div
            aria-hidden="true"
            className="hidden grid-cols-4 text-center text-meta font-medium wide:grid"
          >
            {WORKSPACE_STAGES.map((s) => (
              <span key={s.key} className={s.hue.text}>
                {t(stageLabelKey(s.key, "short"))}
              </span>
            ))}
          </div>
        )}
      </div>
      {jobs.length === 0 ? (
        <p className="py-6 text-small text-fg-muted">
          {t("admin:companyPage.jobs.empty")}
        </p>
      ) : (
        <ul>
          {orderJobs(jobs).map((job) => (
            <JobRow
              key={job.id}
              job={job}
              counts={counts == null ? null : (byId.get(job.id) ?? {})}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

function JobRow({
  job,
  counts,
}: {
  job: CompanyPageJob;
  counts: Record<string, number> | null;
}) {
  const { t } = useTranslation("admin");
  const pending = job.status === JobStatus.PENDING_APPROVAL;
  const date = job.published_at
    ? t("admin:companyPage.jobs.published", { date: formatDateLong(job.published_at) })
    : t("admin:companyPage.jobs.created", { date: formatDateLong(job.created_at) });
  return (
    <li
      onPointerEnter={preloadJobPage}
      onPointerDown={preloadJobPage}
      className={`relative grid items-center gap-y-3 border-b border-line py-4 last:border-b-0 ${interactiveOverlay} wide:pe-[29px] ${COLS}`}
    >
      <div className="min-w-0">
        <Link
          to={jobPath(job.id)}
          className={`block text-base font-medium text-fg ${titleLink}`}
        >
          {job.title}
        </Link>
        <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-small">
          {/* A published job says only when it went live ("פורסמה ב-…" already names its status). */}
          {job.status !== JobStatus.PUBLISHED && (
          <span
            className={`inline-flex items-center gap-1.5 ${pending ? `font-medium ${WAITING_HUE.text}` : "text-fg-muted"}`}
          >
            {pending && (
              <span
                aria-hidden="true"
                className={`size-1.5 shrink-0 rounded-full ${WAITING_HUE.bar}`}
              />
            )}
            {t(`admin:jobs.statusLabels.${job.status}`)}
          </span>
          )}
          <span className="text-fg-muted">{date}</span>
        </p>
      </div>
      {counts == null ? (
        <div
          role="status"
          aria-busy="true"
          aria-label={t("admin:companyPage.jobs.countsLoading")}
        >
          <Skeleton className="h-9 w-full" />
        </div>
      ) : (
        <StagePipeline jobId={job.id} counts={counts} variant="slim" />
      )}
    </li>
  );
}
