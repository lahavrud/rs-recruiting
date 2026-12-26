import { useTranslation } from "react-i18next";

import Button from "@/components/ui/Button";
import Icon from "@/components/ui/Icon";
import Skeleton from "@/components/ui/Skeleton";
import { interactive } from "@/design/interactive";
import type { CandidateSearchHit } from "@/types/candidates";

import ApplicationLink from "./ApplicationLink";

import type { SearchHint } from "../searchUtils";
import type { SearchStatus } from "../useCandidateSearch";


/** The search returns at most this many people (`SEARCH_LIMIT` in candidate_search.py). */
const SEARCH_LIMIT = 10;
const SKELETON_ROWS = 3;

/** The people found: name and phone open the card; each application links to its job. */
export default function SearchResults({
  status,
  hits,
  hint,
  onOpen,
  onNavigate,
  onRetry,
}: {
  status: SearchStatus;
  hits: CandidateSearchHit[];
  hint: SearchHint | null;
  onOpen: (hit: CandidateSearchHit) => void;
  onNavigate: () => void;
  onRetry: () => void;
}) {
  const { t } = useTranslation("admin");

  if (status === "idle") {
    return <p className="py-6 text-small text-fg-muted">{t(hint ? `admin:search.hint.${hint}` : "admin:search.idle")}</p>;
  }
  if (status === "loading") {
    return (
      <div role="status" className="space-y-4 py-4">
        <span className="sr-only">{t("admin:search.loading")}</span>
        {Array.from({ length: SKELETON_ROWS }, (_, i) => (
          <div key={i} className="space-y-2">
            <Skeleton className="h-5 w-48" />
            <Skeleton className="h-4 w-64" />
          </div>
        ))}
      </div>
    );
  }
  if (status === "error") {
    return (
      <div role="alert" className="flex flex-wrap items-center gap-3 py-6 text-small text-fg">
        {t("admin:search.error")}
        <Button variant="secondary" size="control-sm" onClick={onRetry}>
          {t("admin:search.retry")}
        </Button>
      </div>
    );
  }
  if (hits.length === 0) {
    return (
      <p role="status" className="py-6 text-small text-fg-muted">
        {t("admin:search.empty")}
      </p>
    );
  }
  return (
    <div>
      <p role="status" className="sr-only">
        {t("admin:search.found", { count: hits.length })}
      </p>
      <ul className="divide-y divide-line">
        {hits.map((hit) => (
          <li key={hit.id} className="py-2">
            <button
              type="button"
              onClick={() => onOpen(hit)}
              aria-label={t("admin:search.openPerson", { name: hit.full_name })}
              className={`${interactive.row} flex w-full items-center gap-3 rounded-control px-2 py-1.5 text-start`}
            >
              <span dir="auto" className="min-w-0 truncate text-body font-medium text-fg">
                {hit.full_name}
              </span>
              {hit.phone && (
                <span dir="ltr" className="shrink-0 text-small tabular-nums text-fg-muted">
                  {hit.phone}
                </span>
              )}
              <span className="ms-auto shrink-0 text-fg-muted">
                <Icon name="chevron-end" size="sm" />
              </span>
            </button>
            {hit.applications.length > 0 && (
              <ul className="mt-1 flex flex-wrap gap-x-5 gap-y-1 px-2">
                {hit.applications.map((app) => (
                  <li key={app.id} className="min-w-0 max-w-full">
                    <ApplicationLink app={app} onNavigate={onNavigate} />
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
      {hits.length >= SEARCH_LIMIT && <p className="pt-3 text-small text-fg-muted">{t("admin:search.capped")}</p>}
    </div>
  );
}
