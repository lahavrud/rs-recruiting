import { useState, type ReactNode } from "react";

import { Trans, useTranslation } from "react-i18next";
import { Link } from "react-router-dom";

import type { NewTotals } from "@/components/admin/workspace/jobCounts";
import RollingNumber from "@/components/admin/workspace/RollingNumber";
import { jobPath } from "@/components/admin/workspace/workspaceStages";
import { usePageTitle } from "@/hooks/usePageTitle";

import { PENDING_COMPANIES_PATH, dayPart } from "../homeUtils";

const MAX_NUMBER_WORD = 10;

interface Props {
  /** null while loading: the block keeps its height so nothing shifts. */
  totals: NewTotals | null;
  /** Jobs waiting for approval. They sit in the non-open tab, so the status line points at them. */
  pendingIds?: number[];
  /**
   * Companies waiting for approval, otherwise seen only on the companies page's tab.
   * null when the count could not be loaded: nothing is said about them then.
   */
  pendingCompanies?: number | null;
  /** The load failed: stop the placeholder pulsing. */
  failed?: boolean;
}

const PENDING_LINK_CLS =
  "font-medium text-stage-new-text underline decoration-stage-new/40 underline-offset-4 hover:decoration-stage-new-text focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-white/35";

/** Time-of-day greeting plus one status line about what is waiting. */
export default function HomeHeading({ totals, pendingIds = [], pendingCompanies = 0, failed = false }: Props) {
  const { t } = useTranslation("admin");
  // Read the clock once per mount, not on every render (a render must be pure and stable).
  const [part] = useState(() => dayPart(new Date()));
  // The tab is titled like the h1 below: the greeting.
  usePageTitle(t(`admin:home.greeting.${part}`));
  const jobWords = t("admin:home.numbers.f", { returnObjects: true }) as string[];
  // "One", a number word up to ten (משרה and חברה are both feminine), then digits.
  const counted = (n: number, what: "pending" | "companies") =>
    n === 1
      ? t(`admin:home.status.${what}One`)
      : n <= MAX_NUMBER_WORD
        ? t(`admin:home.status.${what}Words`, { n: jobWords[n] })
        : t(`admin:home.status.${what}Digits`, { count: n });

  // One waiting job links to it; several link to the tab where they lead.
  const waiting = pendingIds.length;
  const pending =
    waiting === 0 ? null : (
      <Link to={waiting === 1 ? jobPath(pendingIds[0]) : "/admin?tab=closed"} className={PENDING_LINK_CLS}>
        {counted(waiting, "pending")}
      </Link>
    );

  // Companies waiting for approval: a sentence on its own line, linked to their tab.
  const companies =
    pendingCompanies != null && pendingCompanies > 0 ? (
      <>
        {" "}
        <span className="block">
          <Link to={PENDING_COMPANIES_PATH} className={PENDING_LINK_CLS}>
            {counted(pendingCompanies, "companies")}
          </Link>
          .
        </span>
      </>
    ) : null;

  // Candidates waiting a month or more are not "new": a sentence of their own, on its own
  // line, so the first sentence never wraps mid-phrase to make room for it.
  const long =
    totals && totals.longWaiting > 0 ? (
      <>
        {" "}
        <span className="block">{t("admin:home.status.long", { count: totals.longWaiting })}</span>
      </>
    ) : null;

  let status: ReactNode = null;
  if (totals) {
    if (totals.candidates === 0) {
      if (pending) {
        status = (
          <>
            {t("admin:home.status.noneButPending")} {pending}.{companies}
            {long}
          </>
        );
      } else if (companies || long || pendingCompanies == null) {
        // "All handled" only when it is known to be true, companies included.
        status = (
          <>
            {t("admin:home.status.noneNew")}
            {companies}
            {long}
          </>
        );
      } else {
        status = t("admin:home.status.none");
      }
    } else {
      const whoKey = totals.candidates === 1 ? "whoOne" : "whoMany";
      const where =
        totals.jobs === 1
          ? t("admin:home.status.whereOne")
          : totals.jobs <= MAX_NUMBER_WORD
            ? t("admin:home.status.whereWords", { n: jobWords[totals.jobs] })
            : t("admin:home.status.whereDigits", { count: totals.jobs });
      status = (
        <>
          <Trans
            i18nKey={`admin:home.status.${whoKey}`}
            count={totals.candidates}
            components={{
              hl: <strong className="text-[1.15em] font-bold text-stage-new-text" />,
              num: (
                <strong className="relative -top-[0.1em] inline-flex align-middle text-[1.15em] font-bold text-stage-new-text">
                  <RollingNumber value={totals.candidates} />
                </strong>
              ),
            }}
          />{" "}
          {where}
          {pending ? <>, {pending}.</> : "."}
          {companies}
          {long}
        </>
      );
    }
  }

  return (
    <header className="mb-8 min-h-[84px] sm:mb-10">
      <h1
        data-page-heading
        className="font-display text-[clamp(1.75rem,3.6vw,2.6rem)] leading-[1.1] font-black text-fg focus:outline-none"
      >
        {t(`admin:home.greeting.${part}`)}
      </h1>
      {status != null ? (
        <>
          <p className="mt-3 min-h-7 max-w-[56ch] text-base text-balance text-fg-muted">{status}</p>
          <span aria-hidden="true" className="brass-hairline mt-5 block h-px w-[min(420px,70%)]" />
        </>
      ) : (
        <>
          {/* Same box as the status line and hairline, so the page does not move on load. */}
          <div className="mt-3 flex h-7 items-center" aria-hidden="true">
            {!failed && <div className="h-4 w-64 animate-pulse rounded-sm bg-white/5" />}
          </div>
          <span aria-hidden="true" className="mt-5 block h-px" />
        </>
      )}
    </header>
  );
}
