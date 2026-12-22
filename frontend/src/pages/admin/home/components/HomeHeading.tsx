import { useState, type ReactNode } from "react";

import { Trans, useTranslation } from "react-i18next";

import RollingNumber from "@/components/admin/workspace/RollingNumber";

import { dayPart } from "../homeUtils";

const MAX_NUMBER_WORD = 10;

interface Props {
  /** null while loading: the block keeps its height so nothing shifts. */
  totals: { candidates: number; jobs: number } | null;
  /** The load failed: stop the placeholder pulsing. */
  failed?: boolean;
}

/** Time-of-day greeting plus one status line about what is waiting. */
export default function HomeHeading({ totals, failed = false }: Props) {
  const { t } = useTranslation("admin");
  // Read the clock once per mount, not on every render (a render must be pure and stable).
  const [part] = useState(() => dayPart(new Date()));
  const jobWords = t("admin:home.numbers.f", { returnObjects: true }) as string[];

  let status: ReactNode = null;
  if (totals) {
    if (totals.candidates === 0) {
      status = t("admin:home.status.none");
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
        </>
      );
    }
  }

  return (
    <header className="mb-8 min-h-[84px] sm:mb-10">
      <h1
        data-page-heading
        className="font-display text-[clamp(1.75rem,3.6vw,2.6rem)] leading-[1.1] font-black text-admin-text focus:outline-none"
      >
        {t(`admin:home.greeting.${part}`)}
      </h1>
      {status != null ? (
        <>
          <p className="mt-3 min-h-7 max-w-[56ch] text-base text-admin-muted">{status}</p>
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
