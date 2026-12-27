import { useCallback, useEffect, useState } from "react";
import type { ReactNode } from "react";

import { useTranslation } from "react-i18next";
import { useNavigate, useParams } from "react-router-dom";

import FunnelIcon from "@/components/admin/FunnelIcon";
import ListStateSwitch from "@/components/admin/ListStateSwitch";
import MobileListSkeleton from "@/components/admin/MobileListSkeleton";
import SortControl from "@/components/admin/SortControl";
import SplitPaneLayout from "@/components/admin/SplitPaneLayout";
import Button from "@/components/ui/Button";
import ConfirmDialog from "@/components/ui/ConfirmDialog";
import PageHeader from "@/components/ui/PageHeader";
import SearchInput from "@/components/ui/SearchInput";
import TableSkeleton from "@/components/ui/TableSkeleton";
import { useColumnSort } from "@/hooks/useColumnSort";
import { useDebounce } from "@/hooks/useDebounce";
import { useInfiniteList, type CursorPage } from "@/hooks/useInfiniteList";
import { usePageTitle } from "@/hooks/usePageTitle";
import { useToast } from "@/hooks/useToast";
import { deleteCandidate, getCandidates } from "@/services/adminCandidates";
import type { CandidateAdminRead } from "@/types/candidates";
import { isPhoneQueryTooShort, PHONE_SEARCH_MIN_DIGITS } from "@/utils/phoneSearch";

import CandidateRecordPane from "./components/CandidateRecordPane";
import CandidatesFilterPanel from "./components/CandidatesFilterPanel";
import CandidatesRailList from "./components/CandidatesRailList";
import CandidatesTable from "./components/CandidatesTable";

export default function AdminCandidatesPage() {
  const { t } = useTranslation(["admin", "common", "md"]);
  const toast = useToast();
  const navigate = useNavigate();
  const { id } = useParams<{ id: string }>();
  const selectedId = id != null ? Number(id) : null;
  // An open record titles the page with its name (RecordPane's pageTitle).
  usePageTitle(selectedId == null ? t("admin:candidates.title") : null);

  const [query, setQuery] = useState("");
  const debouncedQuery = useDebounce(query, 200);

  const {
    sort,
    order,
    toggle,
    set: setSort,
  } = useColumnSort<"name" | "created_at">({
    column: "created_at",
    order: "desc",
  });
  const handleSort = (column: "name" | "created_at") =>
    toggle(column, column === "name" ? "asc" : "desc");

  const [includeDeleted, setIncludeDeleted] = useState(false);
  const [isFilterOpen, setIsFilterOpen] = useState(false);

  const fetcher = useCallback(
    (cursor: string | null): Promise<CursorPage<CandidateAdminRead>> =>
      getCandidates({
        cursor,
        q: debouncedQuery.trim() || undefined,
        sort,
        order,
        include_deleted: includeDeleted || undefined,
      }),
    [debouncedQuery, sort, order, includeDeleted],
  );

  const {
    items: candidates,
    isLoading,
    isFetchingMore,
    error,
    sentinelRef,
    reload,
    removeItem,
  } = useInfiniteList<CandidateAdminRead>(fetcher);

  const [deletePending, setDeletePending] = useState<CandidateAdminRead | null>(null);
  const [pendingDelete, setPendingDelete] = useState(false);

  useEffect(() => {
    if (id != null && !Number.isFinite(selectedId)) {
      navigate("/admin/candidates", { replace: true });
    }
  }, [id, selectedId, navigate]);

  async function handleDeleteConfirm() {
    if (!deletePending) return;
    setPendingDelete(true);
    try {
      await deleteCandidate(deletePending.id);
      removeItem((c) => c.id === deletePending.id);
      toast.success(t("admin:candidates.deletedToast"));
      setDeletePending(null);
      if (selectedId === deletePending.id) {
        navigate("/admin/candidates");
      }
    } catch (err) {
      const isAlreadyDeleted =
        typeof err === "object" &&
        err !== null &&
        "response" in err &&
        (err as { response?: { status?: number } }).response?.status === 409;
      toast.error(
        isAlreadyDeleted
          ? t("admin:candidates.errors.alreadyDeleted")
          : t("admin:candidates.errors.deleteFailed"),
      );
    } finally {
      setPendingDelete(false);
    }
  }

  const selectedCandidate =
    selectedId != null ? candidates.find((c) => c.id === selectedId) : undefined;

  const dialogs = (
    <ConfirmDialog
      open={deletePending != null}
      onOpenChange={(o) => !o && setDeletePending(null)}
      title={t("admin:candidates.deleteConfirmTitle", {
        name: deletePending?.full_name ?? "",
      })}
      message={t("admin:candidates.deleteConfirmMessage")}
      confirmLabel={t("admin:candidates.deleteConfirmYes")}
      variant="danger"
      isPending={pendingDelete}
      onConfirm={handleDeleteConfirm}
    />
  );

  const activeFilterCount = (debouncedQuery.trim() ? 1 : 0) + (includeDeleted ? 1 : 0);

  const header = (
    <>
      {/* An open record's name is the page's h1 (CandidateRecordPane). */}
      {selectedId == null && (
        <h1 data-page-heading className="sr-only">
          {t("admin:candidates.title")}
        </h1>
      )}
      <PageHeader
        eyebrow={t("admin:candidates.title")}
        subtitle={t("admin:candidates.subtitle")}
      />
      <div className="mb-3 flex items-stretch gap-2">
        <div className="flex-1">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder={t("admin:candidates.searchPlaceholder")}
            isClearable
          />
        </div>
        <button
          type="button"
          onClick={() => setIsFilterOpen((o) => !o)}
          aria-expanded={isFilterOpen}
          aria-label={t("admin:candidates.openFilters")}
          className={`relative inline-flex shrink-0 items-center gap-1.5 rounded-md border px-3 text-sm font-medium transition-colors duration-200 active:scale-95 ${
            isFilterOpen
              ? "border-copper/50 bg-copper/10 text-white"
              : "border-white/15 bg-card-raised/40 text-white/75 hover:border-copper/40 hover:text-white"
          }`}
        >
          <FunnelIcon />
          <span className="hidden sm:inline">{t("admin:candidates.filters")}</span>
          {activeFilterCount > 0 && (
            <span className="inline-flex size-5 items-center justify-center rounded-full bg-action text-xs font-semibold text-on-action">
              {activeFilterCount}
            </span>
          )}
        </button>
      </div>

      <CandidatesFilterPanel
        isFilterOpen={isFilterOpen}
        activeFilterCount={activeFilterCount}
        query={query}
        setQuery={setQuery}
        includeDeleted={includeDeleted}
        setIncludeDeleted={setIncludeDeleted}
      />
    </>
  );

  const listStateProps = {
    isLoading,
    error,
    onRetry: reload,
    errorMessage: t("admin:candidates.loadError"),
    isEmpty: candidates.length === 0,
    hasQuery: Boolean(debouncedQuery.trim()),
    emptyEyebrow: t("admin:candidates.title"),
    emptyHeadline: t("admin:candidates.empty"),
    noResultsMessage: t("admin:candidates.noResults"),
    // Searching for someone who deleted their account otherwise looks identical to
    // "no such candidate" — the row is there, just filtered out by default.
    emptyDescription: includeDeleted
      ? undefined
      : t("admin:candidates.emptyDeletedHint"),
    emptyAction: includeDeleted ? undefined : (
      <Button variant="ghost" size="sm" onClick={() => setIncludeDeleted(true)}>
        {t("admin:candidates.showDeletedToggle")}
      </Button>
    ),
    // "050" can't match a phone yet: say so, rather than "no such candidate"
    // with a detour to the deleted ones.
    emptyHint: isPhoneQueryTooShort(debouncedQuery)
      ? t("admin:filters.phoneSearchTooShort", { min: PHONE_SEARCH_MIN_DIGITS })
      : undefined,
  };

  function withListState(loading: ReactNode, children: ReactNode) {
    return (
      <ListStateSwitch {...listStateProps} loading={loading}>
        {children}
      </ListStateSwitch>
    );
  }

  // `sortWrapperCls` lets the full-list view drop the sort dropdown on desktop,
  // where CandidatesTable's own sortable column headers already cover it (the
  // applications page gates it the same way). The rail keeps it at every
  // width: it has no column headers to fall back on.
  const renderSortPanel = (sortWrapperCls: string) => (
    <div className={`mb-3 ${sortWrapperCls}`}>
      <SortControl
        ariaLabel={t("admin:candidates.sort.label")}
        value={`${sort}:${order}`}
        onChange={(col, ord) => setSort(col as "name" | "created_at", ord)}
        options={[
          { value: "created_at:desc", label: t("admin:candidates.sort.dateDesc") },
          { value: "created_at:asc", label: t("admin:candidates.sort.dateAsc") },
          { value: "name:asc", label: t("admin:candidates.sort.nameAsc") },
          { value: "name:desc", label: t("admin:candidates.sort.nameDesc") },
        ]}
      />
    </div>
  );

  if (selectedId == null) {
    return (
      <div>
        {header}
        {renderSortPanel("w-full md:hidden")}
        {withListState(
          <>
            <div className="md:hidden">
              <MobileListSkeleton rows={6} />
            </div>
            <div className="hidden md:block">
              <TableSkeleton rows={6} columns={6} />
            </div>
          </>,
          <>
            <div className="md:hidden">
              <CandidatesRailList
                candidates={candidates}
                onView={(c) => navigate(`/admin/candidates/${c.id}`)}
                onDelete={setDeletePending}
                sentinelRef={sentinelRef}
                isFetchingMore={isFetchingMore}
              />
            </div>

            <CandidatesTable
              candidates={candidates}
              sort={sort}
              order={order}
              onSort={handleSort}
              onView={(c) => navigate(`/admin/candidates/${c.id}`)}
              onDelete={setDeletePending}
              sentinelRef={sentinelRef}
              isFetchingMore={isFetchingMore}
            />
          </>,
        )}
        {dialogs}
      </div>
    );
  }

  return (
    <SplitPaneLayout
      recordPresent={selectedId != null}
      showListLabel={t("admin:candidates.record.showList")}
      hideListLabel={t("admin:candidates.record.hideList")}
      rail={
        <>
          {header}
          {renderSortPanel("w-full")}
          <div className="min-h-0 flex-1 overflow-y-auto">
            {withListState(
              <MobileListSkeleton rows={6} />,
              <CandidatesRailList
                candidates={candidates}
                selectedId={selectedId}
                onView={(c) => navigate(`/admin/candidates/${c.id}`)}
                onDelete={setDeletePending}
                sentinelRef={sentinelRef}
                isFetchingMore={isFetchingMore}
              />,
            )}
          </div>
        </>
      }
      record={
        <CandidateRecordPane
          candidateId={selectedId}
          candidate={selectedCandidate}
          onDeleted={(deletedId) => removeItem((c) => c.id === deletedId)}
        />
      }
    >
      {dialogs}
    </SplitPaneLayout>
  );
}
