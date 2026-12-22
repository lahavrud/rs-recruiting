import { useRef, useState } from "react";

import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";

import { UP_STATE } from "@/components/layout/routeDirection";
import CompanyName from "@/components/ui/CompanyName";
import { buttonClass, interactiveRow } from "@/components/ui/interaction";
import type { JobApplicationCounts } from "@/types/jobs";

import JobSwitcher from "./JobSwitcher";

const jobActionCls = `inline-flex h-9 items-center rounded-sm px-2 text-[14px] text-admin-muted hover:text-admin-text ${interactiveRow}`;

interface Props {
  jobId: number;
  title: string | null;
  company: string | null;
  location: string | null;
  jobs: JobApplicationCounts[];
  onEdit: () => void;
  onContact: () => void;
  /** False when the company has no account: there is nothing to email, only a contact person to reach. */
  canEmail: boolean;
}

/** Back link, the title (a button that opens the job switcher), company and place, and the job's own actions. */
export default function JobHeader({ jobId, title, company, location, jobs, onEdit, onContact, canEmail }: Props) {
  const { t } = useTranslation("admin");
  const [switcher, setSwitcher] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  return (
    <header className="relative pb-5">
      <Link to="/admin" state={UP_STATE} className={`${buttonClass({ variant: "quiet", size: "nav" })} -mx-3`}>
        {t("admin:jobPage.back")}
      </Link>
      <div className="relative">
        <button
          ref={anchor}
          type="button"
          aria-haspopup="dialog"
          aria-expanded={switcher}
          aria-label={`${title ?? ""}. ${t("admin:jobPage.switchJob")}`}
          onClick={() => setSwitcher((o) => !o)}
          className={`-mx-2 flex min-h-11 w-[calc(100%+1rem)] items-center gap-1.5 rounded-sm px-2 text-start ${interactiveRow}`}
        >
          {title ? (
            <span className="min-w-0 text-[19px] leading-snug font-semibold text-admin-text">{title}</span>
          ) : (
            <span className="h-6 w-40 animate-pulse rounded-sm bg-white/8" />
          )}
          <svg viewBox="0 0 24 24" aria-hidden="true" className="size-4 shrink-0 fill-none stroke-admin-muted stroke-2" strokeLinecap="round" strokeLinejoin="round">
            <path d="m6 9 6 6 6-6" />
          </svg>
        </button>
        {switcher && <JobSwitcher jobs={jobs} currentId={jobId} anchorRef={anchor} onClose={() => setSwitcher(false)} />}
      </div>
      <p className="mt-0.5 min-h-5 text-[15px] text-admin-muted">
        {company && <CompanyName name={company} />}
        {company && location ? ", " : ""}
        {location}
      </p>
      <div className="-mx-2 mt-1 flex flex-wrap gap-x-1">
        <button type="button" onClick={onEdit} className={jobActionCls}>
          {t("admin:jobPage.editJob")}
        </button>
        <button type="button" onClick={onContact} className={jobActionCls}>
          {t(canEmail ? "admin:jobPage.contactCompany.action" : "admin:jobPage.contactCompany.actionNoAccount")}
        </button>
      </div>
    </header>
  );
}
