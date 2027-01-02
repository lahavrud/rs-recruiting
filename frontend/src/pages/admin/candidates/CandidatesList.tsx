import { useEffect, useMemo, useState } from "react";

import { useTranslation } from "react-i18next";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";

import ChoiceMenu from "@/components/admin/patterns/ChoiceMenu";
import SearchField from "@/components/admin/patterns/SearchField";
import Button from "@/components/ui/Button";
import ConfirmDialog from "@/components/ui/ConfirmDialog";
import EmptyState from "@/components/ui/EmptyState";
import ErrorState from "@/components/ui/ErrorState";
import Skeleton from "@/components/ui/Skeleton";
import { useDebounce } from "@/hooks/useDebounce";
import { useJobCounts } from "@/hooks/useJobCounts";
import { usePageTitle } from "@/hooks/usePageTitle";
import type { PersonEntryState } from "@/pages/admin/person/personUtils";
import type { CandidateListRow } from "@/types/candidates";
import { isPhoneQueryTooShort, PHONE_SEARCH_MIN_DIGITS } from "@/utils/phoneSearch";

import {
  CANDIDATE_QUERY_MAX,
  CANDIDATE_SORTS,
  type CandidateSort,
  type CandidatesQuery,
  isNarrowed,
  readCandidatesQuery,
  withCandidatesQuery,
} from "./candidatesUtils";
import CandidateRow, { CANDIDATE_COLS } from "./components/CandidateRow";
import FilterBar from "./components/FilterBar";
import { useCandidateRows } from "./useCandidateRows";
import { useEraseCandidate } from "./useEraseCandidate";

const SEARCH_DEBOUNCE_MS = 250;
const SKELETON_ROWS = 6;

/**
 * The candidates page (`/admin/candidates`): everyone who applied or signed up, one row each,
 * narrowed by a search (name, email, phone, the jobs they applied to, their CV) and filters.
 * All of it is in the URL (`?q=&stage=&job=&cv=1&noapp=1&sort=&deleted=1`), written with
 * `replace` so Back leaves the page rather than stepping through every keystroke. A person
 * opens their page, `/admin/candidates/:id`. The sidebar's search is another thing: it jumps to
 * one known person.
 */
export default function CandidatesList() {
  const { t } = useTranslation(["admin", "common"]);
  usePageTitle(t("admin:candidates.title"));
  const navigate = useNavigate();
  const { search } = useLocation();
  const [params, setParams] = useSearchParams();
  const query = useMemo(() => readCandidatesQuery(params), [params]);

  // The field keeps what is typed; the URL follows once typing pauses. A change of the URL that
  // isn't ours (a link, the sidebar) replaces the field's text.
  const [text, setText] = useState(query.q);
  const [seenUrlQ, setSeenUrlQ] = useState(query.q);
  const settled = useDebounce(text, SEARCH_DEBOUNCE_MS);
  if (query.q !== seenUrlQ) {
    setSeenUrlQ(query.q);
    if (query.q !== settled.trim()) setText(query.q);
  }
  const update = (patch: Partial<CandidatesQuery>) => setParams((prev) => withCandidatesQuery(prev, patch), { replace: true });
  useEffect(() => {
    if (settled !== text || settled.trim() === query.q) return;
    setParams((prev) => withCandidatesQuery(prev, { q: settled }), { replace: true });
  }, [settled, text, query.q, setParams]);

  // The list searches what the URL says (the settled text), never a half-typed word.
  const { loadMoreAt, ...list } = useCandidateRows(query);
  const { data: jobs } = useJobCounts();
  const [toErase, setToErase] = useState<CandidateListRow | null>(null);
  // With deleted people shown, an erased person stays on the list, now as deleted. Otherwise they
  // are gone from it.
  const eraser = useEraseCandidate(query.deleted ? list.markErased : list.forget);

  const narrowed = isNarrowed(query);
  const clear = () => {
    setText("");
    setParams((prev) => withCandidatesQuery(prev, { q: "", stage: null, job: null, hasCv: false, noApplications: false, deleted: false }), {
      replace: true,
    });
  };
  const phoneHint = isPhoneQueryTooShort(text);

  let body;
  if (list.isLoading) {
    body = (
      <div role="status" className="border-t border-line">
        <span className="sr-only">{t("admin:candidatesList.loading")}</span>
        {Array.from({ length: SKELETON_ROWS }, (_, i) => (
          <div key={i} className={`grid gap-y-3 border-b border-line py-4 ${CANDIDATE_COLS}`}>
            <div className="space-y-2">
              <Skeleton className="h-6 w-48" />
              <Skeleton className="h-4 w-36" />
            </div>
            <Skeleton className="h-5 w-56" />
            <Skeleton className="h-8 w-28 wide:justify-self-end" />
            <span />
          </div>
        ))}
      </div>
    );
  } else if (list.error) {
    body = <ErrorState variant="plain" message={t("admin:candidates.loadError")} onRetry={list.reload} />;
  } else if (list.rows.length === 0) {
    body = narrowed ? (
      <EmptyState
        variant="plain"
        headline={t("admin:candidatesList.noResults")}
        description={t("admin:candidatesList.noResultsHint")}
        action={
          <Button variant="outline" size="control-sm" onClick={clear}>
            {t("admin:candidatesList.clear")}
          </Button>
        }
      />
    ) : (
      <EmptyState variant="plain" headline={t("admin:candidatesList.empty")} description={t("admin:candidatesList.emptyHint")} />
    );
  } else {
    body = (
      <>
        <div aria-hidden="true" className={`hidden pb-2 text-meta text-fg-muted wide:grid ${CANDIDATE_COLS}`}>
          <span>{t("admin:candidatesList.columns.candidate")}</span>
          <span>{t("admin:candidatesList.columns.applications")}</span>
          <span className="text-end">{t("admin:candidatesList.columns.contact")}</span>
          <span />
        </div>
        <ul className="border-t border-line">
          {list.rows.map((row) => (
            <CandidateRow
              key={row.id}
              row={row}
              query={query.q}
              onOpen={(id) => navigate(`/admin/candidates/${id}`, { state: { listSearch: search } satisfies PersonEntryState })}
              onErase={setToErase}
            />
          ))}
          <li ref={loadMoreAt} aria-hidden="true" />
        </ul>
        {list.isFetchingMore && <Skeleton className="mt-4 h-6 w-48" />}
      </>
    );
  }

  const sortChoices = CANDIDATE_SORTS.map((value) => ({ value, label: t(`admin:candidatesList.sort.${value}`) }));
  let found = "";
  if (!list.isLoading && !list.error) {
    found =
      list.rows.length === 0
        ? t("admin:candidatesList.noResults")
        : t("admin:candidatesList.found", { count: list.rows.length, context: list.hasMore ? "more" : undefined });
  }

  return (
    <div className="mx-auto max-w-[1180px] pb-16 pt-2 sm:pt-6">
      <header className="mb-8">
        <h1 data-page-heading className="font-display text-[clamp(1.75rem,3.6vw,2.6rem)] leading-[1.1] font-black text-fg">
          {t("admin:candidates.title")}
        </h1>
        <span aria-hidden="true" className="brass-hairline mt-5 block h-px w-[min(420px,70%)]" />
      </header>

      <div className="mb-3 flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-[1_1_18rem]">
          <SearchField
            value={text}
            onChange={setText}
            label={t("admin:candidatesList.searchLabel")}
            placeholder={t("admin:candidatesList.searchPlaceholder")}
            describedBy="candidates-search-hint"
            maxLength={CANDIDATE_QUERY_MAX}
          />
        </div>
        <ChoiceMenu
          label={t("admin:candidatesList.sort.label")}
          value={query.sort}
          choices={sortChoices}
          onChange={(sort) => update({ sort: sort as CandidateSort })}
        />
      </div>
      <p id="candidates-search-hint" className="mb-3 text-meta text-fg-muted">
        {phoneHint ? t("admin:filters.phoneSearchTooShort", { min: PHONE_SEARCH_MIN_DIGITS }) : t("admin:candidatesList.searchHint")}
      </p>
      <div className="mb-8">
        <FilterBar query={query} jobs={jobs} onChange={update} onClear={clear} />
      </div>

      <section aria-labelledby="candidates-heading">
        <h2 id="candidates-heading" className="sr-only">
          {t("admin:candidatesList.results")}
        </h2>
        <p role="status" className="sr-only">
          {found}
        </p>
        {body}
      </section>

      <ConfirmDialog
        open={toErase != null}
        onOpenChange={(open) => {
          if (!open && !eraser.isPending) setToErase(null);
        }}
        title={t("admin:search.person.deleteTitle", { name: toErase?.full_name ?? "" })}
        message={t("admin:search.person.deleteMessage")}
        confirmLabel={t("admin:search.person.deleteConfirm")}
        variant="destructive"
        isPending={eraser.isPending}
        confirmPhrase={toErase ? { value: toErase.full_name, label: t("admin:search.person.deletePhrase", { name: toErase.full_name }) } : undefined}
        onConfirm={async () => {
          if (toErase && (await eraser.erase(toErase.id))) setToErase(null);
        }}
      />
    </div>
  );
}
