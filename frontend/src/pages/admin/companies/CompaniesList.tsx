import { useEffect, useMemo, useState } from "react";

import { useTranslation } from "react-i18next";
import { useNavigate, useSearchParams } from "react-router-dom";

import ChoiceMenu from "@/components/admin/patterns/ChoiceMenu";
import SearchField from "@/components/admin/patterns/SearchField";
import Button from "@/components/ui/Button";
import EmptyState from "@/components/ui/EmptyState";
import ErrorState from "@/components/ui/ErrorState";
import Icon from "@/components/ui/Icon";
import Skeleton from "@/components/ui/Skeleton";
import { useDebounce } from "@/hooks/useDebounce";
import { usePageTitle } from "@/hooks/usePageTitle";

import CreateCompanyDialog from "../components/CreateCompanyDialog";
import InviteFormDialog from "../components/InviteFormDialog";
import {
  type CompanyOrder,
  type CompanySort,
  matchesInvite,
  matchesPendingCompany,
  matchesQuery,
  readCompanySort,
  writeCompanySort,
} from "./companiesUtils";
import CompanyRow, { COMPANY_COLS } from "./components/CompanyRow";
import InvitesSection from "./components/InvitesSection";
import PendingSection from "./components/PendingSection";
import { useCompanies } from "./useCompanies";
import { useInvites } from "./useInvites";
import { usePendingCompanyList } from "./usePendingCompanyList";

const SEARCH_DEBOUNCE_MS = 200;
const SKELETON_ROWS = 5;

/**
 * The companies list (`/admin/companies`): companies waiting for approval on top (only while
 * there are any), then one row per company with its contact and open jobs, and the sent
 * invites collapsed at the bottom. A company opens its page, `/admin/companies/:id`.
 *
 * `?view=pending` (the registration email, the home's status line) needs nothing: pending is
 * on top. `?view=invites` opens the invites; `?action=invite` also opens the invite form.
 * `?sort=name|joined` (and `?order=asc|desc` when it isn't the sort's natural direction: names
 * A to Z, join dates newest first) orders the active companies; with neither, by name.
 */
export default function CompaniesList() {
  const { t } = useTranslation(["admin", "common"]);
  usePageTitle(t("admin:companies.title"));
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [query, setQuery] = useState("");
  const q = useDebounce(query, SEARCH_DEBOUNCE_MS);
  const [isCreating, setIsCreating] = useState(false);
  const [isInviting, setIsInviting] = useState(() => params.get("action") === "invite");
  const [invitesOpen, setInvitesOpen] = useState(
    () => params.get("view") === "invites" || params.get("action") === "invite",
  );

  // `?view=` and `?action=` are read once (above): drop them, so a reload or Back doesn't
  // reopen the invite form.
  useEffect(() => {
    if (!params.has("view") && !params.has("action")) return;
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete("view");
        next.delete("action");
        return next;
      },
      { replace: true },
    );
  }, [params, setParams]);

  const { sort, order } = useMemo(() => readCompanySort(params), [params]);
  const setSort = (nextSort: CompanySort, nextOrder: CompanyOrder) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        writeCompanySort(next, nextSort, nextOrder);
        return next;
      },
      { replace: true },
    );
  // The infinite lists' sentinels are taken apart: the hooks lint reads any object holding one as a ref.
  const { loadMoreAt, ...companies } = useCompanies(sort, order);
  const { loadMoreAt: pendingLoadMoreAt, ...pending } = usePendingCompanyList(() => {
    companies.reload();
    companies.reloadCounts();
  });
  const { loadMoreAt: invitesLoadMoreAt, ...invites } = useInvites(companies.reloadCounts);

  const shown = companies.companies.filter(({ company_profile: p, user }) =>
    matchesQuery(
      q,
      [p.name, p.contact_first_name, p.contact_last_name, `${p.contact_first_name} ${p.contact_last_name}`, p.contact_email, user?.email],
      [p.contact_mobile_phone, p.contact_landline_phone],
    ),
  );

  let list;
  if (companies.isLoading) {
    list = (
      <div role="status" className="border-t border-line">
        <span className="sr-only">{t("admin:companiesList.loading")}</span>
        {Array.from({ length: SKELETON_ROWS }, (_, i) => (
          <div key={i} className={`grid gap-y-3 border-b border-line py-4 ${COMPANY_COLS}`}>
            <div className="space-y-2">
              <Skeleton className="h-6 w-48" />
              <Skeleton className="h-4 w-28" />
            </div>
            <Skeleton className="h-5 w-56" />
            <Skeleton className="h-8 w-28 wide:justify-self-end" />
          </div>
        ))}
      </div>
    );
  } else if (companies.error) {
    list = <ErrorState variant="plain" message={t("admin:companies.active.loadError")} onRetry={companies.reload} />;
  } else if (companies.companies.length === 0) {
    list = <EmptyState variant="plain" headline={t("admin:companies.active.empty")} />;
  } else if (shown.length === 0) {
    // One "no results" for the page: none while the pending section or the invites have a match.
    const elsewhere =
      pending.rows.some((row) => matchesPendingCompany(row, q)) || invites.invites.some((i) => matchesInvite(i, q));
    list = elsewhere ? null : <p className="py-6 text-small text-fg-muted">{t("admin:companiesList.noMatch")}</p>;
  } else {
    list = (
      <>
        <div aria-hidden="true" className={`hidden pb-2 text-meta text-fg-muted wide:grid ${COMPANY_COLS}`}>
          <span>{t("admin:companiesList.columns.company")}</span>
          <span>{t("admin:companiesList.columns.openJobs")}</span>
          <span className="text-end">{t("admin:companiesList.columns.contact")}</span>
        </div>
        <ul className="border-t border-line">
          {shown.map((row) => (
            <CompanyRow
              key={row.company_profile.id}
              row={row}
              jobs={companies.openJobs?.get(row.company_profile.id) ?? (companies.openJobs || companies.jobsFailed ? [] : null)}
            />
          ))}
          <li ref={loadMoreAt} aria-hidden="true" />
        </ul>
        {companies.isFetchingMore && <Skeleton className="mt-4 h-6 w-48" />}
      </>
    );
  }

  return (
    <div className="mx-auto max-w-[1180px] pb-16 pt-2 sm:pt-6">
      <header className="mb-8">
        <h1 data-page-heading className="font-display text-[clamp(1.75rem,3.6vw,2.6rem)] leading-[1.1] font-black text-fg">
          {t("admin:companies.title")}
        </h1>
        {companies.counts.active != null && (
          <p className="mt-3 text-body text-fg-muted">{t("admin:companiesList.summary", { count: companies.counts.active })}</p>
        )}
        <span aria-hidden="true" className="brass-hairline mt-5 block h-px w-[min(420px,70%)]" />
      </header>

      <div className="mb-8 flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-[1_1_18rem]">
          <SearchField
            value={query}
            onChange={setQuery}
            placeholder={t("admin:companies.searchPlaceholder")}
            label={t("admin:companiesList.searchLabel")}
          />
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" size="control-sm" className="gap-2" onClick={() => setIsCreating(true)}>
            <Icon name="add" size="sm" />
            {t("admin:companies.newCompany")}
          </Button>
          <Button
            variant="secondary"
            size="control-sm"
            className="gap-2"
            onClick={() => {
              setInvitesOpen(true);
              setIsInviting(true);
            }}
          >
            <Icon name="send" size="sm" />
            {t("admin:companiesList.inviteCompany")}
          </Button>
        </div>
      </div>

      <PendingSection pending={pending} loadMoreAt={pendingLoadMoreAt} query={q} />

      <section aria-labelledby="companies-heading">
        <h2 id="companies-heading" className="sr-only">
          {t("admin:companies.tabs.active")}
        </h2>
        {!companies.error && (companies.isLoading || companies.companies.length > 0) && (
          <div className="mb-3 flex sm:justify-end">
            <ChoiceMenu
              label={t("admin:companiesList.sort.label")}
              value={`${sort}:${order}`}
              onChange={(value) => {
                const [col, ord] = value.split(":");
                setSort(col as CompanySort, ord as CompanyOrder);
              }}
              choices={[
                { value: "name:asc", label: t("admin:companiesList.sort.nameAsc") },
                { value: "name:desc", label: t("admin:companiesList.sort.nameDesc") },
                { value: "joined:desc", label: t("admin:companiesList.sort.joinedDesc") },
                { value: "joined:asc", label: t("admin:companiesList.sort.joinedAsc") },
              ]}
            />
          </div>
        )}
        {list}
      </section>

      <InvitesSection open={invitesOpen} onOpenChange={setInvitesOpen} count={companies.counts.invites} invites={invites} loadMoreAt={invitesLoadMoreAt} query={q} />

      <CreateCompanyDialog
        open={isCreating}
        onClose={() => setIsCreating(false)}
        onCreated={(profile) => {
          setIsCreating(false);
          navigate(`/admin/companies/${profile.id}`);
        }}
      />
      <InviteFormDialog
        open={isInviting}
        onClose={() => setIsInviting(false)}
        onCreated={(invite) => {
          setIsInviting(false);
          invites.prepend(invite);
          companies.reloadCounts();
        }}
      />
    </div>
  );
}
