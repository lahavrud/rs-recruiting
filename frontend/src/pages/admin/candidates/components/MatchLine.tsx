import { useTranslation } from "react-i18next";

import type { CandidateListMatch } from "@/types/candidates";

import { splitAtHit } from "../candidatesUtils";

/**
 * Why a row matched the search when it isn't the name or the contact: one line of the CV or
 * the job title around the first hit, the hit emphasised. Plain text (never HTML), cut to one
 * line; the snippet is mixed Hebrew and Latin, so its direction follows its text.
 */
export default function MatchLine({ match, query }: { match: CandidateListMatch; query: string }) {
  const { t } = useTranslation("admin");
  const [before, hit, after] = splitAtHit(match.snippet, query);
  return (
    <p className="relative z-10 mt-1 flex min-w-0 gap-1 text-small text-fg-muted">
      <span className="shrink-0">{t(match.field === "cv" ? "admin:candidatesList.match.cv" : "admin:candidatesList.match.job")}</span>
      <span dir="auto" className="min-w-0 truncate">
        {before}
        {hit && <mark className="bg-transparent font-medium text-fg underline decoration-fg/40 underline-offset-4">{hit}</mark>}
        {after}
      </span>
    </p>
  );
}
