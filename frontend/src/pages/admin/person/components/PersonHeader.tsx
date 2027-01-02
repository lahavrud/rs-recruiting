import { useTranslation } from "react-i18next";
import { Link, useLocation } from "react-router-dom";

import { UP_STATE } from "@/components/layout/routeDirection";
import { buttonClass } from "@/components/ui/interaction";
import { ContactLinks } from "@/pages/admin/job/components/ContactIcons";
import type { CandidateAdminDetail } from "@/types/candidates";
import { formatDateLong } from "@/utils/formatDate";

import { candidatesListPath } from "../personUtils";

/**
 * Back link, the person's name, how to reach them (the job page's icons, with the number and
 * address printed beside them), and when they joined and were last active. A deleted person
 * shows no contact: their details are gone, only the applications and history stay.
 */
export default function PersonHeader({ person }: { person: CandidateAdminDetail }) {
  const { t } = useTranslation("admin");
  const { state } = useLocation();
  const name = person.full_name;
  return (
    <header className="pb-8">
      <Link to={candidatesListPath(state)} state={UP_STATE} className={`${buttonClass({ variant: "quiet", size: "nav" })} -mx-3`}>
        {t("admin:person.back")}
      </Link>
      <h1 data-page-heading dir="auto" className="mt-1 text-headline font-semibold leading-tight text-fg outline-none">
        {name}
        {person.is_deleted && <span className="ms-3 text-body font-normal text-fg-muted">{t("admin:person.deleted")}</span>}
      </h1>
      {!person.is_deleted && (
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
          {/* No one job is in context here, so the chat opens with a plain greeting; each application below has its own. */}
          <ContactLinks
            name={name}
            phone={person.phone}
            email={person.email}
            linkedinUrl={person.linkedin_url}
            edge="start"
            className="-mx-2 flex items-center gap-0.5"
          />
          <div className="flex min-w-0 flex-col text-small text-fg-muted">
            {person.phone && (
              <span dir="ltr" className="text-start tabular-nums">
                {person.phone}
              </span>
            )}
            <span dir="ltr" className="truncate text-start">
              {person.email}
            </span>
          </div>
        </div>
      )}
      {/* Each phrase keeps its date whole: at 400px the line broke inside one ("ב־31 / בדצמבר 2026"). */}
      <p className="mt-4 text-small text-fg-muted">
        <span className="whitespace-nowrap">
          {t(person.has_account ? "admin:person.joined" : "admin:person.added", { date: formatDateLong(person.created_at) })}
          <span className="ms-1" aria-hidden="true">
            ·
          </span>
        </span>{" "}
        {/* The space above is where the line may break, after the dot. */}
        <span className="whitespace-nowrap">{t("admin:person.lastActivity", { date: formatDateLong(person.last_activity) })}</span>
        {!person.is_deleted && !person.has_account && (
          <>
            {" "}
            <span className="ms-2 whitespace-nowrap text-meta">{t("admin:person.noAccount")}</span>
          </>
        )}
      </p>
      {person.resume_summary && !person.is_deleted && (
        <p className="mt-3 max-w-[62ch] text-body text-fg">{person.resume_summary}</p>
      )}
    </header>
  );
}
