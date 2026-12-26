import { useTranslation } from "react-i18next";

import type { ApplicationWithDetails } from "@/types/candidates";

import { isolateRanges } from "../jobPageUtils";

/**
 * One line with the two answers an admin weighs first (salary, strength) and a
 * link that opens every answer. Answers only: the application's record
 * (history, and PR 4's notes) is its own section next to this one.
 */
export default function AnswersLine({ app }: { app: ApplicationWithDetails }) {
  const { t } = useTranslation("admin");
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
            <span key={key} className="wrap-anywhere">
              {t(`admin:jobPage.answers.${key}`)}: <b className="font-medium text-admin-text">{isolateRanges(value)}</b>
            </span>
          ) : null,
        )}
        <span className="ms-auto text-admin-text underline decoration-white/30 underline-offset-4">
          <span className="group-open:hidden">{t("admin:jobPage.answers.all")}</span>
          <span className="hidden group-open:inline">{t("admin:jobPage.answers.hide")}</span>
        </span>
      </summary>
      <dl className="grid gap-x-8 pb-4 pt-2 sm:grid-cols-2">
        {rows.map(([key, value]) => (
          <div key={key} className="py-2">
            <dt className="text-[14px] text-admin-muted">{t(`admin:jobPage.answers.${key}`)}</dt>
            <dd className="mt-0.5 text-[15.5px] leading-relaxed text-admin-text wrap-anywhere">
              {value ? isolateRanges(value) : <span className="text-admin-muted">{t("admin:jobPage.answers.empty")}</span>}
            </dd>
          </div>
        ))}
      </dl>
    </details>
  );
}
