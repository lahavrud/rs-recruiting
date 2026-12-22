import { useTranslation } from "react-i18next";

import { dayPart } from "../homeUtils";

const MAX_NUMBER_WORD = 10;

interface Props {
  /** null while loading: the block keeps its height so nothing shifts. */
  totals: { candidates: number; jobs: number } | null;
}

/** Time-of-day greeting plus one status line about what is waiting. */
export default function HomeHeading({ totals }: Props) {
  const { t } = useTranslation("admin");
  const jobWords = t("admin:home.numbers.f", { returnObjects: true }) as string[];

  let status: string | null = null;
  if (totals) {
    if (totals.candidates === 0) {
      status = t("admin:home.status.none");
    } else {
      const who =
        totals.candidates === 1
          ? t("admin:home.status.whoOne")
          : t("admin:home.status.whoMany", { count: totals.candidates });
      const where =
        totals.jobs === 1
          ? t("admin:home.status.whereOne")
          : totals.jobs <= MAX_NUMBER_WORD
            ? t("admin:home.status.whereWords", { n: jobWords[totals.jobs] })
            : t("admin:home.status.whereDigits", { count: totals.jobs });
      status = `${who} ${where}`;
    }
  }

  return (
    <header className="mb-8 min-h-[84px] sm:mb-10">
      <h1
        data-page-heading
        className="font-display text-[clamp(1.75rem,3.6vw,2.6rem)] leading-[1.1] font-black text-white/95 focus:outline-none"
      >
        {t(`admin:home.greeting.${dayPart(new Date())}`)}
      </h1>
      {status ? (
        <p className="mt-3 max-w-[56ch] text-[15px] text-white/60">{status}</p>
      ) : (
        <div aria-hidden="true" className="mt-4 h-4 w-64 animate-pulse rounded-sm bg-white/5" />
      )}
    </header>
  );
}
