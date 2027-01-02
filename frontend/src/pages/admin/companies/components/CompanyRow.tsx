import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";

import { newCount } from "@/components/admin/workspace/jobCounts";
import { jobPath, stageByKey } from "@/components/admin/workspace/workspaceStages";
import CompanyName from "@/components/ui/CompanyName";
import Skeleton from "@/components/ui/Skeleton";
import { interactive } from "@/design/interactive";
import type { ActiveCompanyRead } from "@/types/companies";
import type { JobApplicationCounts } from "@/types/jobs";
import { formatDateLong } from "@/utils/formatDate";

import { MAX_JOBS_SHOWN } from "../companiesUtils";
import CompanyContact from "./CompanyContact";

/** Columns shared by the list's header and its rows, so they align. */
export const COMPANY_COLS = "wide:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)_8.5rem] wide:gap-x-8";

const NEW_HUE = stageByKey("new").hue;

/** A company's open jobs: each opens its job page; new candidates in the "new" stage's hue. */
function OpenJobs({ jobs }: { jobs: JobApplicationCounts[] | null }) {
  const { t } = useTranslation("admin");
  if (jobs == null) return <Skeleton className="h-5 w-44" />;
  if (jobs.length === 0) {
    return <p className="text-small text-fg-muted">{t("admin:companiesList.noOpenJobs")}</p>;
  }
  const shown = jobs.slice(0, MAX_JOBS_SHOWN);
  const more = jobs.length - shown.length;
  return (
    <div>
      <p className="text-meta text-fg-muted">{t("admin:companiesList.openJobs", { count: jobs.length })}</p>
      <ul className="pointer-events-none relative z-10 mt-1 flex flex-col items-start gap-0.5">
        {shown.map((job) => {
          const fresh = newCount(job);
          return (
            <li key={job.job_id} className="max-w-full">
              <Link
                to={jobPath(job.job_id)}
                className={`${interactive.link} pointer-events-auto inline-flex max-w-full items-baseline gap-2 text-small text-fg`}
              >
                {/* Its own direction on the truncating span itself, so a long Latin title is cut at its end. */}
                <span dir="auto" className="truncate">
                  {job.title}
                </span>
                {fresh > 0 && (
                  <span className={`shrink-0 text-meta font-medium ${NEW_HUE.text}`}>
                    {t("admin:companiesList.newCount", { count: fresh })}
                  </span>
                )}
              </Link>
            </li>
          );
        })}
        {more > 0 && <li className="text-meta text-fg-muted">{t("admin:companiesList.moreJobs", { count: more })}</li>}
      </ul>
    </div>
  );
}

/**
 * One company: its name (opens the company's page) and contact person, its open jobs, and the
 * contact icons. A single grid row from 900px; stacked on a phone.
 */
export default function CompanyRow({
  row,
  jobs,
}: {
  row: ActiveCompanyRead;
  /** null while the job counts load. */
  jobs: JobApplicationCounts[] | null;
}) {
  const { t } = useTranslation("admin");
  const p = row.company_profile;
  const person = `${p.contact_first_name} ${p.contact_last_name}`.trim();
  return (
    <li className={`relative grid gap-y-3 border-b border-line py-4 ${interactive.overlay} wide:items-center ${COMPANY_COLS}`}>
      <div className="min-w-0">
        {/* This link covers the row (the row opens the company); jobs and contacts sit above it. */}
        <Link to={`/admin/companies/${p.id}`} className={`block ${interactive.cover}`}>
          <CompanyName name={p.name} className="text-lead" />
        </Link>
        <p className="mt-0.5 truncate text-small text-fg-muted">
          {/* Names are their own direction: a Latin one keeps its period at its end. */}
          {person ? <span dir="auto">{person}</span> : t("admin:companiesList.noContact")}
          <span className="mx-1" aria-hidden="true"> · </span>
          {/* A company with no account never joined: the team added it. */}
          {t(row.user == null ? "admin:companiesList.added" : "admin:companiesList.joined", {
            date: formatDateLong(p.created_at),
          })}
          {row.user == null && <span className="ms-3 text-meta">{t("admin:companies.noUserAccount")}</span>}
        </p>
      </div>
      <OpenJobs jobs={jobs} />
      <div className="flex wide:justify-end">
        <CompanyContact companyName={p.name} person={person} mobile={p.contact_mobile_phone} email={p.contact_email} />
      </div>
    </li>
  );
}
