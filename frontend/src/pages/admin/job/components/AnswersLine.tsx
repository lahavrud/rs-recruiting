import { useState } from "react";

import { useTranslation } from "react-i18next";

import ApplicationActivityPanel from "@/pages/admin/components/ApplicationActivityPanel";
import type { ApplicationWithDetails } from "@/types/candidates";

import { isolateRanges } from "../jobPageUtils";

/**
 * One line with the two answers an admin weighs first (salary, strength) and
 * a link that opens every answer, then the history of actions. Seam for PR 4:
 * notes mount at the end of the opened block.
 */
export default function AnswersLine({ app }: { app: ApplicationWithDetails }) {
  const { t } = useTranslation("admin");
  const [history, setHistory] = useState(false);
  const rows: [string, string | null][] = [
    ["salary", app.salary_expectations],
    ["strength", app.strength],
    ["service", app.service_concept],
    ["growth", app.growth_area],
  ];
  return (
    <details className="group mt-3.5">
      <summary className="flex cursor-pointer list-none flex-wrap items-baseline gap-x-5 gap-y-1 py-2.5 text-[15.5px] text-admin-muted [&::-webkit-details-marker]:hidden">
        {rows.slice(0, 2).map(([key, value]) =>
          value ? (
            <span key={key}>
              {t(`admin:jobPage.answers.${key}`)}: <b className="font-medium text-admin-text">{isolateRanges(value)}</b>
            </span>
          ) : null,
        )}
        <span className="ms-auto text-admin-text underline decoration-white/30 underline-offset-4">
          <span className="group-open:hidden">{t("admin:jobPage.answers.all")}</span>
          <span className="hidden group-open:inline">{t("admin:jobPage.answers.hide")}</span>
        </span>
      </summary>
      <div className="pb-5 pt-2">
        <dl className="grid gap-x-8 sm:grid-cols-2">
          {rows.map(([key, value]) => (
            <div key={key} className="py-2">
              <dt className="text-[14px] text-admin-muted">{t(`admin:jobPage.answers.${key}`)}</dt>
              <dd className="mt-0.5 text-[15.5px] leading-relaxed text-admin-text">
                {value ? isolateRanges(value) : <span className="text-admin-muted">{t("admin:jobPage.answers.empty")}</span>}
              </dd>
            </div>
          ))}
        </dl>
        <button
          type="button"
          onClick={() => setHistory((s) => !s)}
          aria-expanded={history}
          className="mt-2 h-10 rounded-sm px-2 text-[15px] text-admin-muted hover:bg-white/6 hover:text-admin-text"
        >
          {history ? t("admin:jobPage.history.hide") : t("admin:jobPage.history.show")}
        </button>
        {history && <ApplicationActivityPanel key={app.id} applicationId={app.id} />}
      </div>
    </details>
  );
}
