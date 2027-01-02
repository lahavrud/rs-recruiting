import { useRef, useState } from "react";

import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";

import { UP_STATE } from "@/components/layout/routeDirection";
import CompanyName from "@/components/ui/CompanyName";
import DisclosureChevron from "@/components/ui/DisclosureChevron";
import { buttonClass, interactiveRow } from "@/components/ui/interaction";
import Skeleton from "@/components/ui/Skeleton";
import type { JobApplicationCounts } from "@/types/jobs";

import JobSwitcher from "./JobSwitcher";

const jobActionCls = `inline-flex h-9 items-center rounded-sm px-2 text-small text-fg-muted hover:text-fg ${interactiveRow}`;

interface Props {
  jobId: number;
  title: string | null;
  company: string | null;
  /** The company's profile id: the name links to its page. Null until the job loads. */
  companyId: number | null;
  location: string | null;
  jobs: JobApplicationCounts[];
  onEdit: () => void;
  onContact: () => void;
  /** False when the company has no account: there is nothing to email, only a contact person to reach. */
  canEmail: boolean;
}

/** Back link, the title (a button that opens the job switcher), company and place, and the job's own actions. */
export default function JobHeader({ jobId, title, company, companyId, location, jobs, onEdit, onContact, canEmail }: Props) {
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
            // The title is its own direction inside the RTL button, so "Senior Facilities Manager." keeps its period at its end.
            <span className="min-w-0 text-title leading-snug font-semibold text-fg wrap-anywhere">
              <span dir="auto">{title}</span>
            </span>
          ) : (
            <Skeleton as="span" shape="line" className="h-6 w-40" />
          )}
          <DisclosureChevron open={switcher} className="text-fg-muted" />
        </button>
        {switcher && <JobSwitcher jobs={jobs} currentId={jobId} anchorRef={anchor} onClose={() => setSwitcher(false)} />}
      </div>
      {/* The company's name is isolated (CompanyName is dir="auto"), so "Acme Facilities Co." keeps its period
          before the comma; a long word wraps inside the column. */}
      <p className="mt-0.5 min-h-5 text-body text-fg-muted wrap-anywhere">
        {company &&
          (companyId != null ? (
            <Link to={`/admin/companies/${companyId}`} className={`-mx-1 rounded-sm px-1 hover:underline ${interactiveRow}`}>
              <CompanyName name={company} />
            </Link>
          ) : (
            <CompanyName name={company} />
          ))}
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
