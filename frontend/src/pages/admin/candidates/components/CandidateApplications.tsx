import { useState } from "react";

import { useTranslation } from "react-i18next";

import ApplicationLink from "@/components/admin/patterns/ApplicationLink";
import { interactive } from "@/design/interactive";
import type { CandidateSearchApplication } from "@/types/candidates";

/** A person's applications shown before "and N more" expands the rest. */
const SHOWN = 3;

/** One link per application, "job · stage", each opening the job page on that candidate. */
export default function CandidateApplications({ applications, name }: { applications: CandidateSearchApplication[]; name: string }) {
  const { t } = useTranslation("admin");
  const [isOpen, setOpen] = useState(false);
  if (applications.length === 0) {
    return <p className="text-small text-fg-muted">{t("admin:candidatesList.noApplications")}</p>;
  }
  const shown = isOpen ? applications : applications.slice(0, SHOWN);
  const more = applications.length - shown.length;
  return (
    // Above the row's cover link, but only the links and the button catch the pointer: a click
    // beside them opens the row, as on the companies list.
    <ul
      aria-label={t("admin:candidatesList.applicationsOf", { name })}
      className="pointer-events-none relative z-10 flex flex-col items-start gap-1.5"
    >
      {shown.map((app) => (
        <li key={app.id} className="max-w-full">
          <ApplicationLink app={app} className="pointer-events-auto" />
        </li>
      ))}
      {(more > 0 || isOpen) && applications.length > SHOWN && (
        <li>
          <button
            type="button"
            aria-expanded={isOpen}
            onClick={() => setOpen(!isOpen)}
            className={`${interactive.link} pointer-events-auto text-meta text-fg-muted underline underline-offset-4`}
          >
            {isOpen ? t("admin:candidatesList.fewer") : t("admin:candidatesList.moreApplications", { count: more })}
          </button>
        </li>
      )}
    </ul>
  );
}
